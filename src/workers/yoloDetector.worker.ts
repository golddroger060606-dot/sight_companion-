/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/webgpu';
import type { ExecutionBackend, RawYoloDetection } from '../types/sightCompanion';

export const COCO_CLASSES: readonly string[] = [
  'person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat',
  'traffic light', 'fire hydrant', 'stop sign', 'parking meter', 'bench', 'bird', 'cat', 'dog',
  'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe', 'backpack', 'umbrella',
  'handbag', 'tie', 'suitcase', 'frisbee', 'skis', 'snowboard', 'sports ball', 'kite',
  'baseball bat', 'baseball glove', 'skateboard', 'surfboard', 'tennis racket', 'bottle',
  'wine glass', 'cup', 'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple', 'sandwich',
  'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'chair', 'couch',
  'potted plant', 'bed', 'dining table', 'toilet', 'tv', 'laptop', 'mouse', 'remote',
  'keyboard', 'cell phone', 'microwave', 'oven', 'toaster', 'sink', 'refrigerator', 'book',
  'clock', 'vase', 'scissors', 'teddy bear', 'hair drier', 'toothbrush',
];

const MODEL_CACHE_NAME = 'sight-companion-onnx-v1';
const DEFAULT_MODEL_URL = '/models/yolov8n.onnx';

type IncomingMessage =
  | { type: 'INIT'; modelUrl?: string; scoreThreshold?: number; iouThreshold?: number; labels?: string[] }
  | { type: 'FRAME'; bitmap: ImageBitmap; timestamp: number; inputSize: number }
  | { type: 'CONFIG'; scoreThreshold?: number; iouThreshold?: number }
  | { type: 'DISPOSE' };

interface PendingFrame {
  bitmap: ImageBitmap;
  timestamp: number;
  inputSize: number;
}

let session: ort.InferenceSession | null = null;
let inputName = 'images';
let outputName = 'output0';
let fixedModelSize: number | null = 640;
let activeBackend: ExecutionBackend = 'initializing';
let scoreThreshold = 0.35;
let iouThreshold = 0.45;

/** Label list from the loaded model config; falls back to COCO-80. Detection
 *  never reports a label absent from this list. */
let modelLabels: readonly string[] = COCO_CLASSES;

let isProcessing = false;
let pendingFrame: PendingFrame | null = null;
let framesProcessed = 0;
let framesDropped = 0;
const completionTimes: number[] = [];
let lastFpsLogTime = 0;

let prepCanvas: OffscreenCanvas | null = null;
let prepCtx: OffscreenCanvasRenderingContext2D | null = null;
let tensorDataBuffer: Float32Array | null = null;
let tensorBufferSize = 0;

function ensurePrepResources(size: number) {
  if (!prepCanvas || prepCanvas.width !== size || prepCanvas.height !== size) {
    prepCanvas = new OffscreenCanvas(size, size);
    prepCtx = prepCanvas.getContext('2d', { willReadFrequently: true });
  }
  const needed = 3 * size * size;
  if (!tensorDataBuffer || tensorBufferSize !== needed) {
    tensorDataBuffer = new Float32Array(needed);
    tensorBufferSize = needed;
  }
}

async function fetchModelBuffer(modelUrl: string): Promise<ArrayBuffer> {
  const absoluteUrl = new URL(modelUrl, self.location.origin).href;

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MODEL_CACHE_NAME);
      const cached = await cache.match(absoluteUrl);
      if (cached) {
        return await cached.arrayBuffer();
      }
      const networkResp = await fetch(absoluteUrl);
      if (!networkResp.ok) {
        throw new Error(`Failed to fetch model (${networkResp.status} ${networkResp.statusText})`);
      }
      const cloned = networkResp.clone();
      await cache.put(absoluteUrl, cloned);
      return await networkResp.arrayBuffer();
    } catch {
      // Fall through to direct fetch if CacheStorage is unavailable
    }
  }

  const resp = await fetch(absoluteUrl);
  if (!resp.ok) {
    throw new Error(`Failed to fetch model (${resp.status} ${resp.statusText})`);
  }
  return await resp.arrayBuffer();
}

function inspectInputDynamicity(sess: ort.InferenceSession): number | null {
  const metaAny = sess.inputMetadata as unknown;
  let shape: readonly (number | string)[] | undefined;

  if (Array.isArray(metaAny)) {
    const entry = metaAny.find((m: any) => m?.name === inputName) ?? metaAny[0];
    shape = entry?.shape;
  } else if (metaAny && typeof metaAny === 'object') {
    const entry = (metaAny as Record<string, any>)[inputName];
    shape = entry?.shape;
  }

  if (shape && shape.length >= 4) {
    const h = shape[2];
    const w = shape[3];
    if (typeof h === 'number' && h > 0 && typeof w === 'number' && w > 0 && h === w) {
      return h;
    }
    return null; // Dynamic spatial dims supported
  }
  return 640;
}

async function initSession(modelUrl: string) {
  activeBackend = 'initializing';
  self.postMessage({ type: 'STATUS', backend: activeBackend, message: 'Loading YOLOv8n ONNX model…' });

  const ortBase = new URL('/ort/', self.location.origin).href;
  ort.env.wasm.wasmPaths = ortBase;
  ort.env.wasm.simd = true;

  const isIsolated = Boolean((self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated);
  const hwThreads = typeof self.navigator?.hardwareConcurrency === 'number' ? self.navigator.hardwareConcurrency : 4;
  ort.env.wasm.numThreads = isIsolated ? Math.min(4, Math.max(2, hwThreads)) : 1;

  const modelBuffer = await fetchModelBuffer(modelUrl);

  let canWebGpu = false;
  try {
    const gpu = (self.navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } })?.gpu;
    if (gpu && typeof gpu.requestAdapter === 'function') {
      const adapter = await gpu.requestAdapter();
      canWebGpu = Boolean(adapter);
    }
  } catch {
    canWebGpu = false;
  }

  let createdSession: ort.InferenceSession | null = null;
  if (canWebGpu) {
    try {
      createdSession = await ort.InferenceSession.create(modelBuffer, {
        executionProviders: ['webgpu'],
        graphOptimizationLevel: 'all',
      });
      activeBackend = 'webgpu';
    } catch (gpuErr) {
      console.warn('[YOLOv8n Worker] WebGPU init failed, falling back to WASM:', gpuErr);
      createdSession = null;
    }
  }

  if (!createdSession) {
    createdSession = await ort.InferenceSession.create(modelBuffer, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
    activeBackend = isIsolated ? 'wasm-simd-threaded' : 'wasm-simd';
  }

  session = createdSession;
  inputName = session.inputNames[0] || 'images';
  outputName = session.outputNames[0] || 'output0';
  fixedModelSize = inspectInputDynamicity(session);

  console.info(
    `[YOLOv8n Worker] Ready | backend=${activeBackend} | threads=${ort.env.wasm.numThreads} | dynamicInput=${fixedModelSize === null} | fixedSize=${fixedModelSize}`
  );

  self.postMessage({
    type: 'READY',
    backend: activeBackend,
    isDynamicInput: fixedModelSize === null,
    fixedModelSize,
    threads: ort.env.wasm.numThreads,
  });
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function computeIoU(a: RawYoloDetection['bbox'], b: RawYoloDetection['bbox']): number {
  const ax2 = a.x + a.width;
  const ay2 = a.y + a.height;
  const bx2 = b.x + b.width;
  const by2 = b.y + b.height;

  const ix1 = Math.max(a.x, b.x);
  const iy1 = Math.max(a.y, b.y);
  const ix2 = Math.min(ax2, bx2);
  const iy2 = Math.min(ay2, by2);

  const iw = Math.max(0, ix2 - ix1);
  const ih = Math.max(0, iy2 - iy1);
  const inter = iw * ih;
  if (inter <= 0) return 0;

  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

function nms(detections: RawYoloDetection[], iouThresh: number, maxDetections = 20): RawYoloDetection[] {
  const sorted = [...detections].sort((a, b) => b.confidence - a.confidence);
  const selected: RawYoloDetection[] = [];

  for (const cand of sorted) {
    let suppress = false;
    for (const kept of selected) {
      if (kept.classId === cand.classId && computeIoU(kept.bbox, cand.bbox) > iouThresh) {
        suppress = true;
        break;
      }
    }
    if (!suppress) {
      selected.push(cand);
      if (selected.length >= maxDetections) break;
    }
  }
  return selected;
}

function decodeYoloOutput(
  data: Float32Array,
  dims: readonly number[],
  modelSize: number,
  padX: number,
  padY: number,
  scaledW: number,
  scaledH: number
): RawYoloDetection[] {
  // Supported shapes: [1, 84, N] (standard Ultralytics) or [1, N, 84]
  const d1 = dims[1] ?? 84;
  const d2 = dims[2] ?? 8400;
  const channelsFirst = d1 < d2; // true for [1, 84, 8400]
  const numChannels = channelsFirst ? d1 : d2;
  const numAnchors = channelsFirst ? d2 : d1;
  const numClasses = Math.min(modelLabels.length, numChannels - 4);
  if (numClasses <= 0 || numAnchors <= 0) return [];

  const raw: RawYoloDetection[] = [];

  for (let i = 0; i < numAnchors; i++) {
    let bestClass = -1;
    let bestScore = scoreThreshold;

    if (channelsFirst) {
      for (let c = 0; c < numClasses; c++) {
        const score = data[(4 + c) * numAnchors + i];
        if (score > bestScore) {
          bestScore = score;
          bestClass = c;
        }
      }
      if (bestClass < 0) continue;

      const cx = data[0 * numAnchors + i];
      const cy = data[1 * numAnchors + i];
      const w = data[2 * numAnchors + i];
      const h = data[3 * numAnchors + i];

      const x1 = clamp01((cx - w * 0.5 - padX) / scaledW);
      const y1 = clamp01((cy - h * 0.5 - padY) / scaledH);
      const x2 = clamp01((cx + w * 0.5 - padX) / scaledW);
      const y2 = clamp01((cy + h * 0.5 - padY) / scaledH);

      const bw = x2 - x1;
      const bh = y2 - y1;
      if (bw <= 0.005 || bh <= 0.005) continue;

      raw.push({
        classId: bestClass,
        label: modelLabels[bestClass] || `class_${bestClass}`,
        confidence: bestScore,
        bbox: { x: x1, y: y1, width: bw, height: bh },
      });
    } else {
      const base = i * numChannels;
      for (let c = 0; c < numClasses; c++) {
        const score = data[base + 4 + c];
        if (score > bestScore) {
          bestScore = score;
          bestClass = c;
        }
      }
      if (bestClass < 0) continue;

      const cx = data[base];
      const cy = data[base + 1];
      const w = data[base + 2];
      const h = data[base + 3];

      const x1 = clamp01((cx - w * 0.5 - padX) / scaledW);
      const y1 = clamp01((cy - h * 0.5 - padY) / scaledH);
      const x2 = clamp01((cx + w * 0.5 - padX) / scaledW);
      const y2 = clamp01((cy + h * 0.5 - padY) / scaledH);

      const bw = x2 - x1;
      const bh = y2 - y1;
      if (bw <= 0.005 || bh <= 0.005) continue;

      raw.push({
        classId: bestClass,
        label: modelLabels[bestClass] || `class_${bestClass}`,
        confidence: bestScore,
        bbox: { x: x1, y: y1, width: bw, height: bh },
      });
    }
  }

  // Some exports output normalized coords in [0..1] instead of pixels [0..modelSize];
  // fixedModelSize/modelSize scaling handles standard Ultralytics pixel coordinates.
  void modelSize;
  return nms(raw, iouThreshold, 20);
}

function updateAndComputeFps(nowMs: number, inferenceMs: number): number {
  completionTimes.push(nowMs);
  if (completionTimes.length > 10) {
    completionTimes.shift();
  }
  if (completionTimes.length >= 2) {
    const elapsedMs = completionTimes[completionTimes.length - 1] - completionTimes[0];
    if (elapsedMs > 0) {
      return ((completionTimes.length - 1) * 1000) / elapsedMs;
    }
  }
  return inferenceMs > 0 ? 1000 / inferenceMs : 0;
}

async function processSingleFrame(frame: PendingFrame) {
  if (!session) {
    frame.bitmap.close();
    return;
  }

  const modelSize = fixedModelSize ?? frame.inputSize;
  ensurePrepResources(modelSize);

  if (!prepCtx || !tensorDataBuffer) {
    frame.bitmap.close();
    return;
  }

  const startMs = performance.now();

  const srcW = frame.bitmap.width;
  const srcH = frame.bitmap.height;
  const scale = Math.min(modelSize / srcW, modelSize / srcH);
  const scaledW = Math.max(1, Math.round(srcW * scale));
  const scaledH = Math.max(1, Math.round(srcH * scale));
  const padX = Math.floor((modelSize - scaledW) / 2);
  const padY = Math.floor((modelSize - scaledH) / 2);

  prepCtx.fillStyle = '#727272';
  prepCtx.fillRect(0, 0, modelSize, modelSize);
  prepCtx.drawImage(frame.bitmap, padX, padY, scaledW, scaledH);
  frame.bitmap.close();

  const imgData = prepCtx.getImageData(0, 0, modelSize, modelSize).data;
  const channelStride = modelSize * modelSize;
  const gOffset = channelStride;
  const bOffset = channelStride * 2;
  const inv255 = 1 / 255;

  for (let i = 0, p = 0; i < channelStride; i++, p += 4) {
    tensorDataBuffer[i] = imgData[p] * inv255;
    tensorDataBuffer[gOffset + i] = imgData[p + 1] * inv255;
    tensorDataBuffer[bOffset + i] = imgData[p + 2] * inv255;
  }

  const inputTensor = new ort.Tensor('float32', tensorDataBuffer, [1, 3, modelSize, modelSize]);
  let outputTensor: ort.Tensor | undefined;

  try {
    const results = await session.run({ [inputName]: inputTensor });
    outputTensor = results[outputName] ?? Object.values(results)[0];
    const outData = outputTensor.data as Float32Array;
    const detections = decodeYoloOutput(outData, outputTensor.dims, modelSize, padX, padY, scaledW, scaledH);

    const endMs = performance.now();
    const inferenceMs = endMs - startMs;
    framesProcessed++;
    const realFps = updateAndComputeFps(endMs, inferenceMs);

    if (endMs - lastFpsLogTime >= 2000) {
      lastFpsLogTime = endMs;
      console.info(
        `[YOLOv8n Worker] FPS=${realFps.toFixed(2)} | inference=${inferenceMs.toFixed(1)}ms | backend=${activeBackend} | input=${frame.inputSize}px (tensor=${modelSize}px) | dropped=${framesDropped}`
      );
    }

    self.postMessage({
      type: 'DETECTIONS',
      timestamp: frame.timestamp,
      detections,
      fps: Number(realFps.toFixed(2)),
      inferenceMs: Number(inferenceMs.toFixed(1)),
      backend: activeBackend,
      inputSize: frame.inputSize,
      modelInputSize: modelSize,
      isDynamicInput: fixedModelSize === null,
      framesProcessed,
      framesDropped,
    });
  } finally {
    inputTensor.dispose?.();
    outputTensor?.dispose?.();
  }
}

async function drainFrameLoop(initialFrame: PendingFrame) {
  isProcessing = true;
  let current: PendingFrame | null = initialFrame;
  try {
    while (current) {
      await processSingleFrame(current);
      current = pendingFrame;
      pendingFrame = null;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[YOLOv8n Worker] Inference error:', message);
    self.postMessage({ type: 'ERROR', error: message });
  } finally {
    isProcessing = false;
  }
}

self.onmessage = async (event: MessageEvent<IncomingMessage>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'INIT') {
    if (typeof msg.scoreThreshold === 'number') scoreThreshold = msg.scoreThreshold;
    if (typeof msg.iouThreshold === 'number') iouThreshold = msg.iouThreshold;
    if (Array.isArray(msg.labels) && msg.labels.every((l) => typeof l === 'string')) {
      modelLabels = msg.labels.slice();
    }
    try {
      await initSession(msg.modelUrl || DEFAULT_MODEL_URL);
    } catch (err) {
      activeBackend = 'error';
      const message = err instanceof Error ? err.message : String(err);
      console.error('[YOLOv8n Worker] Init failed:', message);
      self.postMessage({ type: 'ERROR', error: message });
    }
    return;
  }

  if (msg.type === 'CONFIG') {
    if (typeof msg.scoreThreshold === 'number') scoreThreshold = msg.scoreThreshold;
    if (typeof msg.iouThreshold === 'number') iouThreshold = msg.iouThreshold;
    return;
  }

  if (msg.type === 'FRAME') {
    const incoming: PendingFrame = {
      bitmap: msg.bitmap,
      timestamp: msg.timestamp,
      inputSize: msg.inputSize,
    };

    if (isProcessing) {
      // Keep only the newest frame; close any superseded pending frame immediately
      if (pendingFrame) {
        pendingFrame.bitmap.close();
        framesDropped++;
      }
      pendingFrame = incoming;
      return;
    }

    void drainFrameLoop(incoming);
    return;
  }

  if (msg.type === 'DISPOSE') {
    if (pendingFrame) {
      pendingFrame.bitmap.close();
      pendingFrame = null;
    }
    try {
      await session?.release?.();
    } catch {}
    session = null;
  }
};
