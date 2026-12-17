/**
 * Loadable model configuration for Sight Companion.
 *
 * The label list, per-class reference sizes, and severity rules are loaded
 * from a JSON config file (`/model-config.json`) so a custom-trained model
 * (e.g. potholes, open drains, poles, steps, auto-rickshaws, cattle, speed
 * breakers) can replace yolov8n without code changes. A fallback embedded
 * config (YOLOv8n COCO-80) is used when the file is missing or invalid.
 *
 * The app never claims detection of any class the loaded model does not
 * include: detection labels come exclusively from the loaded config.
 */

import {
  type DetectionConfig,
  DEFAULT_DETECTION_CONFIG,
  type ClassReferenceSize,
} from './detectionConfig';

export { DEFAULT_DETECTION_CONFIG };
export type { DetectionConfig };

const MODEL_CONFIG_URL = '/model-config.json';

export interface ModelClassReference {
  heightM: number;
  widthM: number;
}

export interface RawModelConfig {
  model?: { name?: string; labels?: string[]; inputSize?: number };
  classes?: { vehicle?: string[]; person?: string[] };
  referenceSizes?: Record<string, ModelClassReference>;
  severity?: Partial<DetectionConfig['severity']>;
  hysteresis?: Partial<DetectionConfig['hysteresis']>;
  userSpeed?: Partial<DetectionConfig['userSpeed']>;
  vehicleAnnounceMaxDistanceM?: number;
}

/**
 * Embedded default configuration: YOLOv8n COCO-80 labels and reference
 * sizes matching the historical CLASS_REFERENCE_SIZES table. Any COCO class
 * without an explicit reference size falls back to DEFAULT_REFERENCE_SIZE.
 */
const COCO_LABELS = [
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

const EMBEDDED_REFERENCE_SIZES: Record<string, ClassReferenceSize> = {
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

const DEFAULT_REFERENCE_SIZE: ClassReferenceSize = { heightM: 0.75, widthM: 0.5 };

/**
 * Embedded fallback config used when /model-config.json is unavailable.
 */
export const DEFAULT_MODEL_CONFIG: DetectionConfig = {
  ...DEFAULT_DETECTION_CONFIG,
  classes: {
    vehicle: ['car', 'truck', 'bus', 'motorcycle', 'bicycle', 'train'],
    person: ['person'],
  },
  referenceSizes: EMBEDDED_REFERENCE_SIZES,
  defaultReferenceSize: DEFAULT_REFERENCE_SIZE,
  labels: COCO_LABELS,
};

/**
 * Normalises and validates a raw config object into a DetectionConfig,
 * falling back to embedded defaults for any missing or invalid section.
 */
export function normaliseModelConfig(raw: unknown): DetectionConfig {
  const cfg = (raw && typeof raw === 'object') ? (raw as Record<string, unknown>) : {};
  const model = (cfg.model && typeof cfg.model === 'object') ? (cfg.model as Record<string, unknown>) : {};
  const classes = (cfg.classes && typeof cfg.classes === 'object') ? (cfg.classes as Record<string, unknown>) : {};
  const severity = (cfg.severity && typeof cfg.severity === 'object') ? (cfg.severity as Record<string, unknown>) : {};
  const hysteresis = (cfg.hysteresis && typeof cfg.hysteresis === 'object') ? (cfg.hysteresis as Record<string, unknown>) : {};
  const userSpeed = (cfg.userSpeed && typeof cfg.userSpeed === 'object') ? (cfg.userSpeed as Record<string, unknown>) : {};
  const freeSpace = (cfg.freeSpace && typeof cfg.freeSpace === 'object') ? (cfg.freeSpace as Record<string, unknown>) : {};

  const labels = Array.isArray(cfg.labels) && cfg.labels.every((l) => typeof l === 'string')
    ? (cfg.labels as string[])
    : DEFAULT_MODEL_CONFIG.labels;

  const vehicle = Array.isArray(classes.vehicle) && classes.vehicle.every((c) => typeof c === 'string')
    ? (classes.vehicle as string[])
    : DEFAULT_MODEL_CONFIG.classes.vehicle;
  const person = Array.isArray(classes.person) && classes.person.every((c) => typeof c === 'string')
    ? (classes.person as string[])
    : DEFAULT_MODEL_CONFIG.classes.person;

  const refSizes: Record<string, ClassReferenceSize> = {};
  if (cfg.referenceSizes && typeof cfg.referenceSizes === 'object') {
    for (const [key, value] of Object.entries(cfg.referenceSizes as Record<string, unknown>)) {
      const v = value as Record<string, unknown> | undefined;
      if (v && typeof v.heightM === 'number' && typeof v.widthM === 'number' && Number.isFinite(v.heightM) && Number.isFinite(v.widthM)) {
        refSizes[key.toLowerCase()] = { heightM: v.heightM, widthM: v.widthM };
      }
    }
  }

  const clampNumber = (value: unknown, fallback: number, min: number, max: number): number => {
    const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    return Math.max(min, Math.min(max, n));
  };

  return {
    labels,
    classes: { vehicle, person },
    referenceSizes: Object.keys(refSizes).length > 0 ? refSizes : DEFAULT_MODEL_CONFIG.referenceSizes,
    defaultReferenceSize: DEFAULT_REFERENCE_SIZE,
    userSpeed: {
      defaultMps: clampNumber(userSpeed.defaultMps, DEFAULT_DETECTION_CONFIG.userSpeed.defaultMps, 0.1, 5.0),
      minMps: clampNumber(userSpeed.minMps, DEFAULT_DETECTION_CONFIG.userSpeed.minMps, 0.1, 5.0),
      maxMps: clampNumber(userSpeed.maxMps, DEFAULT_DETECTION_CONFIG.userSpeed.maxMps, 0.1, 5.0),
    },
    severity: {
      personObstacleAheadCriticalTtcSec: clampNumber(severity.personObstacleAheadCriticalTtcSec, DEFAULT_DETECTION_CONFIG.severity.personObstacleAheadCriticalTtcSec, 0, 60),
      personObstacleAheadImportantTtcSec: clampNumber(severity.personObstacleAheadImportantTtcSec, DEFAULT_DETECTION_CONFIG.severity.personObstacleAheadImportantTtcSec, 0, 60),
      vehicleAheadCriticalTtcSec: clampNumber(severity.vehicleAheadCriticalTtcSec, DEFAULT_DETECTION_CONFIG.severity.vehicleAheadCriticalTtcSec, 0, 60),
      vehicleAheadImportantTtcSec: clampNumber(severity.vehicleAheadImportantTtcSec, DEFAULT_DETECTION_CONFIG.severity.vehicleAheadImportantTtcSec, 0, 60),
      obstacleAheadMinDistanceCriticalM: clampNumber(severity.obstacleAheadMinDistanceCriticalM, DEFAULT_DETECTION_CONFIG.severity.obstacleAheadMinDistanceCriticalM, 0, 20),
      flankCriticalM: clampNumber(severity.flankCriticalM, DEFAULT_DETECTION_CONFIG.severity.flankCriticalM, 0, 10),
      flankApproachingCriticalM: clampNumber(severity.flankApproachingCriticalM, DEFAULT_DETECTION_CONFIG.severity.flankApproachingCriticalM, 0, 10),
      flankImportantM: clampNumber(severity.flankImportantM, DEFAULT_DETECTION_CONFIG.severity.flankImportantM, 0, 10),
    },
    hysteresis: {
      escalationHoldFrames: Math.max(1, Math.min(5, typeof hysteresis.escalationHoldFrames === 'number' ? hysteresis.escalationHoldFrames : DEFAULT_DETECTION_CONFIG.hysteresis.escalationHoldFrames)),
      historyFrameCount: Math.max(2, Math.min(10, typeof hysteresis.historyFrameCount === 'number' ? hysteresis.historyFrameCount : DEFAULT_DETECTION_CONFIG.hysteresis.historyFrameCount)),
      minHoldMs: Math.max(0, typeof hysteresis.minHoldMs === 'number' ? hysteresis.minHoldMs : DEFAULT_DETECTION_CONFIG.hysteresis.minHoldMs),
    },
    freeSpace: {
      enabledByDefault: Boolean(freeSpace.enabledByDefault),
      centralMinX: clampNumber(freeSpace.centralMinX, DEFAULT_DETECTION_CONFIG.freeSpace.centralMinX, 0, 1),
      centralMaxX: clampNumber(freeSpace.centralMaxX, DEFAULT_DETECTION_CONFIG.freeSpace.centralMaxX, 0, 1),
      importantTtcSec: clampNumber(freeSpace.importantTtcSec, DEFAULT_DETECTION_CONFIG.freeSpace.importantTtcSec, 0, 60),
    },
    vehicleAnnounceMaxDistanceM: clampNumber(cfg.vehicleAnnounceMaxDistanceM, DEFAULT_DETECTION_CONFIG.vehicleAnnounceMaxDistanceM, 0, 100),
  };
}

/**
 * Loads the model config from a JSON URL with an embedded fallback. Rejected
 * or invalid responses fall back silently to the embedded COCO-80 config and
 * record a diagnostic so operators know the custom config was not applied.
 */
export async function loadModelConfig(url: string = MODEL_CONFIG_URL): Promise<DetectionConfig> {
  if (typeof fetch === 'undefined') {
    return DEFAULT_MODEL_CONFIG;
  }
  try {
    const resp = await fetch(url, { cache: 'no-store' });
    if (!resp.ok) {
      console.warn(`[ModelConfig] ${url} returned ${resp.status}; using embedded default config`);
      return DEFAULT_MODEL_CONFIG;
    }
    const raw = await resp.json();
    return normaliseModelConfig(raw);
  } catch (err) {
    console.warn(`[ModelConfig] Failed to load ${url}; using embedded default config:`, err);
    return DEFAULT_MODEL_CONFIG;
  }
}
