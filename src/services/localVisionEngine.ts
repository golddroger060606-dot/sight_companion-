import type {
  DetectorMetrics,
  HazardDetection,
  RawYoloDetection,
  TrackedObject,
} from '../types/sightCompanion';
import { speechArbiter } from './audioService';
import { contextAwareSpeechManager } from './contextAwareSpeechManager';
import { diagnosticsService } from './diagnosticsService';
import { ObjectTracker, trackedObjectsToHazards } from './objectTracker';
import { configureReferenceSizes } from './distanceEstimator';
import { ultrasonicSensorBridge } from './ultrasonicSensor';
import { loadModelConfig, DEFAULT_DETECTION_CONFIG } from './modelConfig';
import { estimateFreeSpace, type FreeSpaceEstimate } from './freeSpaceEstimator';
import type { DetectionConfig } from './detectionConfig';

export interface LocalVisionFrameOutput {
  tracks: TrackedObject[];
  hazards: HazardDetection[];
  metrics: DetectorMetrics;
  freeSpace: FreeSpaceEstimate | null;
  modelConfigLoaded: boolean;
}

type VisionUpdateListener = (output: LocalVisionFrameOutput) => void;
type MetricsListener = (metrics: DetectorMetrics) => void;

const INPUT_SIZE_TIERS = [640, 416, 320] as const;
const LOW_FPS_THRESHOLD = 3.0;
const WARMUP_FRAMES_BEFORE_ADAPT = 3;
const CONSECUTIVE_LOW_FPS_TO_ADAPT = 2;

export class LocalVisionEngine {
  private worker: Worker | null = null;
  private isInitializing = false;
  private isWorkerReady = false;
  private isFrameInFlight = false;

  private modelConfig: DetectionConfig = structuredClone(DEFAULT_DETECTION_CONFIG);
  private tracker = new ObjectTracker(this.modelConfig);
  private visionListeners: Set<VisionUpdateListener> = new Set();
  private metricsListeners: Set<MetricsListener> = new Set();

  private tierIndex = 0;
  private consecutiveLowFpsCount = 0;
  private hasSpokenReducedMode = false;
  private lastAspectRatio = 16 / 9;

  private freeSpaceEnabled = false;
  private userSpeedMps = DEFAULT_DETECTION_CONFIG.userSpeed.defaultMps;

  private latestTracks: TrackedObject[] = [];
  private latestHazards: HazardDetection[] = [];
  private latestFreeSpace: FreeSpaceEstimate | null = null;
  private modelConfigLoaded = false;

  private metrics: DetectorMetrics = {
    fps: 0,
    inferenceMs: 0,
    backend: 'initializing',
    inputSize: INPUT_SIZE_TIERS[0],
    modelInputSize: 640,
    reducedPerformanceMode: false,
    isDynamicInput: false,
    framesProcessed: 0,
    framesDropped: 0,
    modelLoaded: false,
    statusMessage: 'Idle',
  };

  public subscribeDetections(cb: VisionUpdateListener): () => void {
    this.visionListeners.add(cb);
    return () => {
      this.visionListeners.delete(cb);
    };
  }

  public subscribeMetrics(cb: MetricsListener): () => void {
    this.metricsListeners.add(cb);
    cb(this.metrics);
    return () => {
      this.metricsListeners.delete(cb);
    };
  }

  public getMetrics(): DetectorMetrics {
    return this.metrics;
  }

  public getLatestTracks(): TrackedObject[] {
    return this.latestTracks;
  }

  public getLatestHazards(): HazardDetection[] {
    return this.latestHazards;
  }

  public getLatestFreeSpace(): FreeSpaceEstimate | null {
    return this.latestFreeSpace;
  }

  public getModelConfig(): DetectionConfig {
    return this.modelConfig;
  }

  public isModelConfigLoaded(): boolean {
    return this.modelConfigLoaded;
  }

  public setFreeSpaceEnabled(enabled: boolean): void {
    this.freeSpaceEnabled = enabled;
    if (!enabled) {
      this.latestFreeSpace = null;
    }
  }

  public getFreeSpaceEnabled(): boolean {
    return this.freeSpaceEnabled;
  }

  /** Walking speed in km/h (from GPS / step detection); converted to m/s internally. */
  public setUserSpeedKmh(speedKmh: number | null): void {
    this.userSpeedMps = speedKmh != null ? Math.max(0, speedKmh) / 3.6 : DEFAULT_DETECTION_CONFIG.userSpeed.defaultMps;
  }

  public getUserSpeedMps(): number {
    return this.userSpeedMps;
  }

  public async ensureStarted(): Promise<void> {
    if (this.worker && (this.isWorkerReady || this.isInitializing)) {
      return;
    }

    this.isInitializing = true;
    this.updateMetrics({
      backend: 'initializing',
      modelLoaded: false,
      statusMessage: 'Loading detection model config…',
    });

    // Load the model config (labels, reference sizes, severity rules). Falls back
    // to the embedded YOLOv8n COCO-80 config if the file is unavailable.
    try {
      this.modelConfig = await loadModelConfig();
      this.modelConfigLoaded = true;
      this.tracker = new ObjectTracker(this.modelConfig);
      contextAwareSpeechManager.setModelConfig(this.modelConfig);
      configureReferenceSizes(this.modelConfig.referenceSizes);
      diagnosticsService.recordInfo(
        'detector',
        `Model config loaded: ${this.modelConfig.labels.length} labels (${this.modelConfig.classes.vehicle.join(', ')} vehicles).`
      );
    } catch {
      this.modelConfigLoaded = false;
      diagnosticsService.recordWarning(
        'detector',
        'Model config unavailable; using embedded defaults.'
      );
    }

    this.updateMetrics({
      backend: 'initializing',
      modelLoaded: false,
      statusMessage: 'Initializing local YOLOv8n worker…',
    });

    const worker = new Worker(new URL('../workers/yoloDetector.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker = worker;

    worker.onmessage = (event: MessageEvent<any>) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'STATUS') {
        this.updateMetrics({
          backend: msg.backend || 'initializing',
          statusMessage: msg.message || 'Loading model…',
        });
        return;
      }

      if (msg.type === 'READY') {
        this.isInitializing = false;
        this.isWorkerReady = true;
        diagnosticsService.recordSuccess(
          'detector',
          `Local YOLOv8n model loaded and ready (${msg.backend}).`
        );
        this.updateMetrics({
          backend: msg.backend,
          isDynamicInput: Boolean(msg.isDynamicInput),
          modelInputSize: msg.fixedModelSize ?? INPUT_SIZE_TIERS[this.tierIndex],
          modelLoaded: true,
          statusMessage: `Local YOLOv8n active (${msg.backend})`,
        });
        return;
      }

      if (msg.type === 'DETECTIONS') {
        this.isFrameInFlight = false;
        const rawDetections: RawYoloDetection[] = Array.isArray(msg.detections) ? msg.detections : [];
        const fps = Number(msg.fps ?? 0);
        const framesProcessed = Number(msg.framesProcessed ?? 0);

        this.evaluateAdaptiveQuality(fps, framesProcessed);

        const ultrasonic = ultrasonicSensorBridge.getFreshReading();
        const tracks = this.tracker.update(
          rawDetections,
          msg.timestamp || Date.now(),
          ultrasonic,
          this.lastAspectRatio,
          this.userSpeedMps
        );
        const hazards = trackedObjectsToHazards(tracks, this.modelConfig);

        this.latestTracks = tracks;
        this.latestHazards = hazards;

        if (this.freeSpaceEnabled) {
          this.latestFreeSpace = estimateFreeSpace(
            tracks,
            this.modelConfig.freeSpace?.centralMinX ?? 0.33,
            this.modelConfig.freeSpace?.centralMaxX ?? 0.67
          );
        } else {
          this.latestFreeSpace = null;
        }

        const nextMetrics: DetectorMetrics = {
          fps,
          inferenceMs: Number(msg.inferenceMs ?? 0),
          backend: msg.backend || this.metrics.backend,
          inputSize: INPUT_SIZE_TIERS[this.tierIndex],
          modelInputSize: Number(msg.modelInputSize ?? 640),
          reducedPerformanceMode: this.tierIndex > 0,
          isDynamicInput: Boolean(msg.isDynamicInput),
          framesProcessed,
          framesDropped: Number(msg.framesDropped ?? 0),
          modelLoaded: true,
          statusMessage: this.tierIndex > 0 ? 'Reduced performance mode' : `Running (${msg.backend})`,
        };
        this.metrics = nextMetrics;
        this.metricsListeners.forEach((cb) => cb(nextMetrics));

        const output: LocalVisionFrameOutput = {
          tracks,
          hazards,
          metrics: nextMetrics,
          freeSpace: this.latestFreeSpace,
          modelConfigLoaded: this.modelConfigLoaded,
        };
        this.visionListeners.forEach((cb) => cb(output));
        return;
      }

      if (msg.type === 'ERROR') {
        this.isInitializing = false;
        this.isFrameInFlight = false;
        const errMsg = msg.error || 'Unknown detector worker error';
        diagnosticsService.recordError('detector', errMsg);
        this.updateMetrics({
          backend: 'error',
          statusMessage: `Detector error: ${errMsg}`,
        });
      }
    };

    worker.onerror = (err) => {
      this.isInitializing = false;
      this.isFrameInFlight = false;
      const errMsg = err.message || 'Failed to load detector worker';
      diagnosticsService.recordError('detector', errMsg);
      this.updateMetrics({
        backend: 'error',
        statusMessage: `Worker error: ${errMsg}`,
      });
    };

    worker.postMessage({
      type: 'INIT',
      modelUrl: '/models/yolov8n.onnx',
      scoreThreshold: 0.35,
      iouThreshold: 0.45,
      labels: this.modelConfig.labels,
    });
  }

  /**
   * Captures and sends the newest video/canvas frame as a zero-copy ImageBitmap
   * ONLY if the worker is ready and not currently awaiting an in-flight frame.
   */
  public async submitFrame(source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap): Promise<boolean> {
    if (!this.worker || !this.isWorkerReady || this.isFrameInFlight) {
      return false;
    }

    const srcW =
      typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement
        ? source.videoWidth
        : source.width;
    const srcH =
      typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement
        ? source.videoHeight
        : source.height;
    if (srcW <= 0 || srcH <= 0) {
      return false;
    }

    this.lastAspectRatio = srcW / srcH;
    const targetSize = INPUT_SIZE_TIERS[this.tierIndex];

    this.isFrameInFlight = true;
    try {
      // Pre-resize toward target inputSize so adaptive quality reduces transfer & preprocessing work
      const scale = Math.min(1, targetSize / Math.max(srcW, srcH));
      const resizeW = Math.max(1, Math.round(srcW * scale));
      const resizeH = Math.max(1, Math.round(srcH * scale));

      const bitmap = await createImageBitmap(source, {
        resizeWidth: resizeW,
        resizeHeight: resizeH,
        resizeQuality: this.tierIndex > 0 ? 'low' : 'medium',
      });

      this.worker.postMessage(
        {
          type: 'FRAME',
          bitmap,
          timestamp: Date.now(),
          inputSize: targetSize,
        },
        [bitmap]
      );
      return true;
    } catch {
      this.isFrameInFlight = false;
      return false;
    }
  }

  private evaluateAdaptiveQuality(fps: number, framesProcessed: number) {
    if (framesProcessed < WARMUP_FRAMES_BEFORE_ADAPT) {
      return;
    }

    if (fps > 0 && fps < LOW_FPS_THRESHOLD) {
      this.consecutiveLowFpsCount++;
      if (
        this.consecutiveLowFpsCount >= CONSECUTIVE_LOW_FPS_TO_ADAPT &&
        this.tierIndex < INPUT_SIZE_TIERS.length - 1
      ) {
        this.tierIndex++;
        this.consecutiveLowFpsCount = 0;
        const newSize = INPUT_SIZE_TIERS[this.tierIndex];

        console.warn(
          `[AdaptiveQuality] Real detector FPS (${fps.toFixed(2)}) < ${LOW_FPS_THRESHOLD}; reducing input size to ${newSize}px.`
        );

        if (!this.hasSpokenReducedMode) {
          this.hasSpokenReducedMode = true;
          speechArbiter.speak('Reduced performance mode', {
            priority: 'important',
            bypassCooldown: true,
          });
        }

        this.updateMetrics({
          inputSize: newSize,
          reducedPerformanceMode: true,
          statusMessage: 'Reduced performance mode',
        });
      }
    } else {
      this.consecutiveLowFpsCount = 0;
    }
  }

  public resetQualityMode(): void {
    this.tierIndex = 0;
    this.consecutiveLowFpsCount = 0;
    this.hasSpokenReducedMode = false;
    this.updateMetrics({
      inputSize: INPUT_SIZE_TIERS[0],
      reducedPerformanceMode: false,
      statusMessage: this.isWorkerReady ? `Running (${this.metrics.backend})` : 'Idle',
    });
  }

  public stop(): void {
    this.isFrameInFlight = false;
    this.tracker.reset();
    this.latestTracks = [];
    this.latestHazards = [];
    this.latestFreeSpace = null;
    if (this.worker) {
      try {
        this.worker.postMessage({ type: 'DISPOSE' });
        this.worker.terminate();
      } catch {}
      this.worker = null;
    }
    this.isWorkerReady = false;
    this.isInitializing = false;
    this.updateMetrics({
      fps: 0,
      inferenceMs: 0,
      modelLoaded: false,
      backend: 'initializing',
      statusMessage: 'Stopped',
    });
  }

  private updateMetrics(partial: Partial<DetectorMetrics>) {
    this.metrics = { ...this.metrics, ...partial };
    this.metricsListeners.forEach((cb) => cb(this.metrics));
  }
}

export const localVisionEngine = new LocalVisionEngine();
