/**
 * Detection severity / timing configuration for Sight Companion.
 *
 * All thresholds are expressed as time-to-contact (TTC) so warnings fire
 * based on when an obstacle will reach the user, not just how far away it is.
 * TTC = distance / closing speed, where closing speed = user walking speed
 * (GPS / step detection, default 1.0 m/s, clamped 0.5-2.0) plus the object's
 * measured approach rate (0 when unknown).
 *
 * Hysteresis keeps alerts honest: a severity must hold for 2 of 3 frames
 * before escalating, and cannot drop for 1 s once reached, so alerts neither
 * flicker nor arrive late.
 */

export interface UserSpeedConfig {
  defaultMps: number;
  minMps: number;
  maxMps: number;
}

export interface SeverityThresholds {
  /** Person / obstacle straight ahead: critical TTC (seconds) */
  personObstacleAheadCriticalTtcSec: number;
  /** Person / obstacle straight ahead: important TTC (seconds) */
  personObstacleAheadImportantTtcSec: number;
  /** Vehicle straight ahead: critical TTC (seconds) */
  vehicleAheadCriticalTtcSec: number;
  /** Vehicle straight ahead: important TTC (seconds) */
  vehicleAheadImportantTtcSec: number;
  /** Any obstacle straight ahead closer than this is always critical (metres) */
  obstacleAheadMinDistanceCriticalM: number;
  /** Flank (left/right): critical distance (metres) */
  flankCriticalM: number;
  /** Flank (left/right): critical distance when approaching (metres) */
  flankApproachingCriticalM: number;
  /** Flank (left/right): important distance (metres) */
  flankImportantM: number;
}

export interface HysteresisConfig {
  /** Frames (out of the history window) a raw severity must hold before escalating */
  escalationHoldFrames: number;
  /** Size of the raw-severity history window (frames) */
  historyFrameCount: number;
  /** Minimum time (ms) a severity is held before it may drop */
  minHoldMs: number;
}

export interface FreeSpaceConfig {
  enabledByDefault: boolean;
  /** Normalised x-range of the central corridor band */
  centralMinX: number;
  centralMaxX: number;
  /** TTC (s) below which the central corridor raises an unknown-obstacle warning */
  importantTtcSec: number;
}

export interface DetectionConfig {
  /** Loaded model label list (classId -> label mapping). Detection never
   *  claims a class absent from this list. */
  labels: string[];
  classes: {
    vehicle: string[];
    person: string[];
  };
  /** Per-class real-world reference dimensions (metres) for distance estimation. */
  referenceSizes: Record<string, ClassReferenceSize>;
  defaultReferenceSize: ClassReferenceSize;
  userSpeed: UserSpeedConfig;
  severity: SeverityThresholds;
  hysteresis: HysteresisConfig;
  freeSpace: FreeSpaceConfig;
  /** Vehicles are announced from the earliest reliable distance up to this range (metres) */
  vehicleAnnounceMaxDistanceM: number;
}

export interface ClassReferenceSize {
  heightM: number;
  widthM: number;
}

export const DEFAULT_DETECTION_CONFIG: DetectionConfig = {
  labels: [],
  classes: {
    vehicle: ['car', 'truck', 'bus', 'motorcycle', 'bicycle', 'train'],
    person: ['person'],
  },
  referenceSizes: {},
  defaultReferenceSize: { heightM: 0.75, widthM: 0.5 },
  userSpeed: {
    defaultMps: 1.0,
    minMps: 0.5,
    maxMps: 2.0,
  },
  severity: {
    personObstacleAheadCriticalTtcSec: 3,
    personObstacleAheadImportantTtcSec: 6,
    vehicleAheadCriticalTtcSec: 6,
    vehicleAheadImportantTtcSec: 10,
    obstacleAheadMinDistanceCriticalM: 1.5,
    flankCriticalM: 0.9,
    flankApproachingCriticalM: 1.5,
    flankImportantM: 1.8,
  },
  hysteresis: {
    escalationHoldFrames: 2,
    historyFrameCount: 3,
    minHoldMs: 1000,
  },
  freeSpace: {
    enabledByDefault: false,
    centralMinX: 0.33,
    centralMaxX: 0.67,
    importantTtcSec: 6,
  },
  vehicleAnnounceMaxDistanceM: 15,
};

export function clampUserSpeedMps(speedMps: number, config: DetectionConfig): number {
  return Math.max(config.userSpeed.minMps, Math.min(config.userSpeed.maxMps, speedMps));
}

export function computeTtcSeconds(distanceMeters: number, closingSpeedMps: number): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) return Infinity;
  if (!Number.isFinite(closingSpeedMps) || closingSpeedMps <= 0) return Infinity;
  return distanceMeters / closingSpeedMps;
}
