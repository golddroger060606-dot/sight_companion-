import type {
  DistanceSource,
  NormalizedBoundingBox,
  UltrasonicReading,
  VisionDirection,
} from '../types/sightCompanion';
import type { ClassReferenceSize } from './detectionConfig';
export type { ClassReferenceSize } from './detectionConfig';

/**
 * Real-world reference dimensions (in metres) for common obstacle and COCO classes.
 */
export const CLASS_REFERENCE_SIZES: Record<string, ClassReferenceSize> = {
  person: { heightM: 1.7, widthM: 0.5 },
  bicycle: { heightM: 1.05, widthM: 1.7 },
  car: { heightM: 1.5, widthM: 1.85 },
  motorcycle: { heightM: 1.15, widthM: 0.8 },
  bus: { heightM: 3.1, widthM: 2.55 },
  train: { heightM: 3.8, widthM: 3.0 },
  truck: { heightM: 2.8, widthM: 2.4 },
  boat: { heightM: 1.8, widthM: 2.2 },
  'traffic light': { heightM: 0.75, widthM: 0.3 },
  'fire hydrant': { heightM: 0.75, widthM: 0.35 },
  'stop sign': { heightM: 0.75, widthM: 0.75 },
  'parking meter': { heightM: 1.2, widthM: 0.3 },
  bench: { heightM: 0.85, widthM: 1.5 },
  dog: { heightM: 0.6, widthM: 0.8 },
  cat: { heightM: 0.3, widthM: 0.45 },
  backpack: { heightM: 0.48, widthM: 0.34 },
  umbrella: { heightM: 0.85, widthM: 0.9 },
  handbag: { heightM: 0.35, widthM: 0.3 },
  suitcase: { heightM: 0.65, widthM: 0.45 },
  chair: { heightM: 0.85, widthM: 0.55 },
  couch: { heightM: 0.85, widthM: 2.0 },
  'potted plant': { heightM: 0.8, widthM: 0.45 },
  bed: { heightM: 0.65, widthM: 1.6 },
  'dining table': { heightM: 0.75, widthM: 1.4 },
  toilet: { heightM: 0.75, widthM: 0.45 },
  tv: { heightM: 0.65, widthM: 1.1 },
  laptop: { heightM: 0.25, widthM: 0.35 },
  refrigerator: { heightM: 1.75, widthM: 0.8 },
  bottle: { heightM: 0.25, widthM: 0.08 },
  cup: { heightM: 0.12, widthM: 0.09 },
  'cell phone': { heightM: 0.15, widthM: 0.075 },
};

export const DEFAULT_REFERENCE_SIZE: ClassReferenceSize = { heightM: 0.75, widthM: 0.5 };

/**
 * Seeds or merges reference sizes from a loaded model config so custom-trained
 * models can provide their own per-class dimensions without code changes.
 */
export function configureReferenceSizes(sizes: Record<string, ClassReferenceSize>): void {
  for (const [label, size] of Object.entries(sizes)) {
    CLASS_REFERENCE_SIZES[label.toLowerCase()] = size;
  }
}

export const CALIBRATABLE_CLASSES = [
  'person',
  'chair',
  'car',
  'bicycle',
  'bench',
  'dining table',
  'couch',
  'fire hydrant',
  'suitcase',
  'backpack',
  'bottle',
  'dog',
];

export interface DistanceCalibrationConfig {
  focalLengthNorm: number; // Normalized vertical focal length (f / imageHeight)
  classHeightOverrides: Record<string, number>;
  lastCalibratedAt: number | null;
  lastCalibrationNote: string | null;
}

const STORAGE_KEY_BASE = 'sight_companion_distance_calibration';
const DEFAULT_FOCAL_LENGTH_NORM = 0.9; // ~58 deg vertical FOV typical on mobile rear cameras

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export class DistanceCalibrationStore {
  private storageKey: string;
  private config: DistanceCalibrationConfig;
  private listeners: Set<(cfg: DistanceCalibrationConfig) => void> = new Set();

  constructor(profileId: string = 'default') {
    this.storageKey = `${STORAGE_KEY_BASE}:${profileId}`;
    this.config = this.load();
  }

  /** Switches the active camera + mount profile; calibration is saved per profile. */
  public setProfile(profileId: string): void {
    const next = `${STORAGE_KEY_BASE}:${profileId}`;
    if (next === this.storageKey) return;
    this.storageKey = next;
    this.config = this.load();
    this.persist();
  }

  public getProfileId(): string {
    return this.storageKey.replace(`${STORAGE_KEY_BASE}:`, '');
  }

  /** Lists saved camera + mount calibration profile ids. */
  public static listProfileIds(): string[] {
    if (typeof localStorage === 'undefined') return [];
    const ids: string[] = [];
    const prefix = `${STORAGE_KEY_BASE}:`;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix)) {
        ids.push(key.slice(prefix.length));
      }
    }
    return ids.sort();
  }

  private load(): DistanceCalibrationConfig {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(this.storageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<DistanceCalibrationConfig>;
          return {
            focalLengthNorm:
              typeof parsed.focalLengthNorm === 'number'
                ? clamp(parsed.focalLengthNorm, 0.3, 2.5)
                : DEFAULT_FOCAL_LENGTH_NORM,
            classHeightOverrides:
              parsed.classHeightOverrides && typeof parsed.classHeightOverrides === 'object'
                ? parsed.classHeightOverrides
                : {},
            lastCalibratedAt: typeof parsed.lastCalibratedAt === 'number' ? parsed.lastCalibratedAt : null,
            lastCalibrationNote: typeof parsed.lastCalibrationNote === 'string' ? parsed.lastCalibrationNote : null,
          };
        }
      }
    } catch {
      // Ignore storage errors
    }
    return {
      focalLengthNorm: DEFAULT_FOCAL_LENGTH_NORM,
      classHeightOverrides: {},
      lastCalibratedAt: null,
      lastCalibrationNote: null,
    };
  }

  private persist(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.storageKey, JSON.stringify(this.config));
      }
    } catch {
      // Ignore storage errors
    }
    this.listeners.forEach((cb) => cb(this.config));
  }

  public getConfig(): DistanceCalibrationConfig {
    return this.config;
  }

  public subscribe(listener: (cfg: DistanceCalibrationConfig) => void): () => void {
    this.listeners.add(listener);
    listener(this.config);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getReferenceSize(label: string): ClassReferenceSize {
    const key = label.toLowerCase();
    const base = CLASS_REFERENCE_SIZES[key] ?? DEFAULT_REFERENCE_SIZE;
    const overrideHeight = this.config.classHeightOverrides[key];
    return {
      heightM: typeof overrideHeight === 'number' && overrideHeight > 0.05 ? overrideHeight : base.heightM,
      widthM: base.widthM,
    };
  }

  public setFocalLengthNorm(focalLengthNorm: number, note?: string): void {
    this.config = {
      ...this.config,
      focalLengthNorm: Number(clamp(focalLengthNorm, 0.3, 2.5).toFixed(3)),
      lastCalibratedAt: Date.now(),
      lastCalibrationNote: note ?? this.config.lastCalibrationNote,
    };
    this.persist();
  }

  public setClassHeightOverride(label: string, heightM: number): void {
    const key = label.toLowerCase();
    this.config = {
      ...this.config,
      classHeightOverrides: {
        ...this.config.classHeightOverrides,
        [key]: Number(clamp(heightM, 0.05, 6.0).toFixed(2)),
      },
    };
    this.persist();
  }

  /**
   * Calibrates normalized camera focal length from a known real-world distance
   * and an observed normalized bounding box height (0..1).
   */
  public calibrateFromDetection(
    label: string,
    measuredBboxHeight: number,
    knownDistanceMeters: number
  ): number {
    const ref = this.getReferenceSize(label);
    const safeBboxH = clamp(measuredBboxHeight, 0.03, 0.98);
    const safeDist = clamp(knownDistanceMeters, 0.3, 20.0);
    const computedFocal = (safeDist * safeBboxH) / ref.heightM;
    this.setFocalLengthNorm(
      computedFocal,
      `Calibrated on ${label} (${ref.heightM}m tall) at ${safeDist}m`
    );
    return this.config.focalLengthNorm;
  }

  public reset(): void {
    this.config = {
      focalLengthNorm: DEFAULT_FOCAL_LENGTH_NORM,
      classHeightOverrides: {},
      lastCalibratedAt: null,
      lastCalibrationNote: 'Reset to defaults',
    };
    this.persist();
  }
}

export const distanceCalibrationStore = new DistanceCalibrationStore();

/**
 * Estimates obstacle distance in metres using the pinhole camera model and
 * per-class real-world reference sizes.
 */
export function estimateDistanceFromBbox(
  label: string,
  bbox: NormalizedBoundingBox,
  frameAspectRatio: number = 16 / 9
): number {
  const cfg = distanceCalibrationStore.getConfig();
  const ref = distanceCalibrationStore.getReferenceSize(label);

  const safeH = Math.max(bbox.height, 0.025);
  const safeW = Math.max(bbox.width, 0.025);

  const distByHeight = (ref.heightM * cfg.focalLengthNorm) / safeH;

  // If the box is clipped vertically at the top/bottom edges, fall back toward width estimate
  const verticallyClipped = bbox.y <= 0.02 || bbox.y + bbox.height >= 0.98;
  const horizontallyClipped = bbox.x <= 0.02 || bbox.x + bbox.width >= 0.98;

  let estimated = distByHeight;
  if (verticallyClipped && !horizontallyClipped) {
    const focalNormX = cfg.focalLengthNorm / frameAspectRatio;
    const distByWidth = (ref.widthM * focalNormX) / safeW;
    estimated = Math.min(distByHeight, distByWidth);
  }

  return Number(clamp(estimated, 0.2, 25.0).toFixed(2));
}

/**
 * Resolves the final obstacle distance, fusing a fresh ultrasonic sensor value
 * from the camera module when the object lies in the central forward beam.
 */
export function resolveObstacleDistance(
  label: string,
  bbox: NormalizedBoundingBox,
  direction: VisionDirection,
  clockPosition: number,
  ultrasonicReading: UltrasonicReading | null,
  frameAspectRatio: number = 16 / 9
): { distanceMeters: number; distanceSource: DistanceSource } {
  const bboxDist = estimateDistanceFromBbox(label, bbox, frameAspectRatio);

  const inUltrasonicBeam = direction === 'ahead' || clockPosition === 12;
  if (
    ultrasonicReading &&
    ultrasonicReading.valid !== false &&
    inUltrasonicBeam &&
    ultrasonicReading.distanceMeters > 0.05 &&
    ultrasonicReading.distanceMeters < 12.0
  ) {
    const usDist = ultrasonicReading.distanceMeters;
    const diff = Math.abs(bboxDist - usDist);
    if (diff <= Math.max(0.4, 0.35 * usDist)) {
      const fused = 0.75 * usDist + 0.25 * bboxDist;
      return {
        distanceMeters: Number(fused.toFixed(2)),
        distanceSource: 'fused',
      };
    }
    if (usDist < bboxDist) {
      return {
        distanceMeters: Number(usDist.toFixed(2)),
        distanceSource: 'ultrasonic',
      };
    }
  }

  return {
    distanceMeters: bboxDist,
    distanceSource: 'bbox_estimate',
  };
}

/**
 * Formats any distance so spoken output ALWAYS follows "about X metres".
 */
export function formatSpokenDistance(distanceMeters: number): string {
  const clamped = clamp(distanceMeters, 0.2, 25);
  let valueStr: string;

  if (clamped < 1.0) {
    valueStr = (Math.round(clamped * 10) / 10).toFixed(1);
  } else if (clamped < 4.0) {
    const roundedHalf = Math.round(clamped * 2) / 2;
    valueStr = roundedHalf === 1 ? '1.0' : Number.isInteger(roundedHalf) ? String(roundedHalf) : roundedHalf.toFixed(1);
  } else {
    valueStr = String(Math.round(clamped));
  }

  return `about ${valueStr} metres`;
}
