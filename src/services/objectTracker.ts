import type {
  HazardDetection,
  NormalizedBoundingBox,
  RawYoloDetection,
  TrackedObject,
  UltrasonicReading,
  VisionDirection,
} from '../types/sightCompanion';
import { formatSpokenDistance, resolveObstacleDistance } from './distanceEstimator';
import {
  DetectionConfig,
  clampUserSpeedMps,
  computeTtcSeconds,
  DEFAULT_DETECTION_CONFIG,
} from './detectionConfig';

interface TrackHistorySample {
  timestamp: number;
  distanceMeters: number;
  bboxHeight: number;
}

interface InternalTrack {
  trackId: string;
  numericId: number;
  classId: number;
  label: string;
  confidence: number;
  bbox: NormalizedBoundingBox;
  direction: VisionDirection;
  clockPosition: number;
  distanceMeters: number;
  distanceSource: TrackedObject['distanceSource'];
  isApproaching: boolean;
  approachRateMps: number;
  severity: 'critical' | 'important' | 'info';
  framesTracked: number;
  missedFrames: number;
  lastSeenAt: number;
  history: TrackHistorySample[];
  /** Raw severities observed over the last N frames, for hysteresis escalation. */
  severityHistory: ('critical' | 'important' | 'info')[];
  /** Earliest time at which the severity may drop (escalation lock). */
  severityLockedUntilMs: number;
}

function computeIoU(a: NormalizedBoundingBox, b: NormalizedBoundingBox): number {
  const ix1 = Math.max(a.x, b.x);
  const iy1 = Math.max(a.y, b.y);
  const ix2 = Math.min(a.x + a.width, b.x + b.width);
  const iy2 = Math.min(a.y + a.height, b.y + b.height);
  const iw = Math.max(0, ix2 - ix1);
  const ih = Math.max(0, iy2 - iy1);
  const inter = iw * ih;
  if (inter <= 0) return 0;
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

function centerDistance(a: NormalizedBoundingBox, b: NormalizedBoundingBox): number {
  const ax = a.x + a.width * 0.5;
  const ay = a.y + a.height * 0.5;
  const bx = b.x + b.width * 0.5;
  const by = b.y + b.height * 0.5;
  return Math.hypot(ax - bx, ay - by);
}

export function classifySpatialPosition(bbox: NormalizedBoundingBox): {
  direction: VisionDirection;
  clockPosition: number;
} {
  const cx = bbox.x + bbox.width * 0.5;

  let direction: VisionDirection = 'ahead';
  if (cx < 0.36) direction = 'left';
  else if (cx > 0.64) direction = 'right';

  let clockPosition = 12;
  if (cx < 0.22) clockPosition = 10;
  else if (cx < 0.42) clockPosition = 11;
  else if (cx <= 0.58) clockPosition = 12;
  else if (cx <= 0.78) clockPosition = 1;
  else clockPosition = 2;

  return { direction, clockPosition };
}

/**
 * Time-to-contact based severity.
 *
 * TTC = distance / closing speed; closing speed = user walking speed plus the
 * object's measured approach rate (0 when unknown).
 *
 * Persons/obstacles ahead: critical TTC <= 3 s, important <= 6 s.
 * Vehicles: critical TTC <= 6 s, important <= 10 s.
 * Minimum distance floor: any obstacle ahead < 1.5 m is critical.
 */
export function computeSeverity(
  label: string,
  direction: VisionDirection,
  distanceMeters: number,
  closingSpeedMps: number,
  isApproaching: boolean,
  config: DetectionConfig
): 'critical' | 'important' | 'info' {
  const lower = label.toLowerCase();
  const isVehicle = config.classes.vehicle.includes(lower);
  const ttcSec = computeTtcSeconds(distanceMeters, closingSpeedMps);

  if (direction === 'ahead') {
    // Minimum distance floor: anything very close ahead is critical regardless of TTC.
    if (distanceMeters < config.severity.obstacleAheadMinDistanceCriticalM) {
      return 'critical';
    }

    if (isVehicle) {
      if (ttcSec <= config.severity.vehicleAheadCriticalTtcSec) return 'critical';
      if (ttcSec <= config.severity.vehicleAheadImportantTtcSec) return 'important';
    } else {
      if (ttcSec <= config.severity.personObstacleAheadCriticalTtcSec) return 'critical';
      if (ttcSec <= config.severity.personObstacleAheadImportantTtcSec) return 'important';
    }
    return 'info';
  }

  // Left or right flanks
  if (distanceMeters <= config.severity.flankCriticalM) {
    return 'critical';
  }
  if (isApproaching && distanceMeters <= config.severity.flankApproachingCriticalM) {
    return 'critical';
  }
  if (distanceMeters <= config.severity.flankImportantM) {
    return 'important';
  }
  return 'info';
}

function isVehicleClass(label: string, config: DetectionConfig): boolean {
  return config.classes.vehicle.includes(label.toLowerCase());
}

function isPersonClass(label: string, config: DetectionConfig): boolean {
  return config.classes.person.includes(label.toLowerCase());
}

function mapLabelToCategory(label: string, config: DetectionConfig): HazardDetection['category'] {
  const lower = label.toLowerCase();
  if (isPersonClass(label, config)) return 'person';
  if (isVehicleClass(label, config)) return 'vehicle';
  return 'obstacle';
}

function chooseAction(
  direction: VisionDirection,
  severity: 'critical' | 'important' | 'info',
  isApproaching: boolean,
  bbox: NormalizedBoundingBox
): HazardDetection['action'] {
  if (severity === 'critical') return 'stop';
  if (isApproaching && direction === 'ahead') return 'wait';
  if (direction === 'ahead') {
    const cx = bbox.x + bbox.width * 0.5;
    return cx < 0.5 ? 'turn_right' : 'turn_left';
  }
  return 'caution';
}

export class ObjectTracker {
  private tracks: Map<string, InternalTrack> = new Map();
  private nextNumericId = 1;
  private readonly maxMissedFrames = 5;
  private readonly maxAgeMs = 1400;
  private readonly config: DetectionConfig;

  constructor(config: DetectionConfig = DEFAULT_DETECTION_CONFIG) {
    this.config = config;
  }

  public setUserSpeedMps(speedMps: number): void {
    // Stored on the config is not thread-safe friendly; keep a local override.
    this.userSpeedOverrideMps = clampUserSpeedMps(speedMps, this.config);
  }

  private userSpeedOverrideMps: number = DEFAULT_DETECTION_CONFIG.userSpeed.defaultMps;

  public update(
    detections: RawYoloDetection[],
    timestampMs: number,
    ultrasonicReading: UltrasonicReading | null,
    frameAspectRatio: number = 16 / 9,
    userSpeedMps?: number
  ): TrackedObject[] {
    const userSpeed = clampUserSpeedMps(userSpeedMps ?? this.userSpeedOverrideMps, this.config);
    const activeTracks = Array.from(this.tracks.values());
    const matchedTrackIds = new Set<string>();
    const matchedDetIndices = new Set<number>();

    // Score candidate (track, detection) pairs of the same class
    const pairs: { track: InternalTrack; detIdx: number; score: number }[] = [];
    for (let dIdx = 0; dIdx < detections.length; dIdx++) {
      const det = detections[dIdx];
      for (const trk of activeTracks) {
        if (trk.classId !== det.classId) continue;
        const iou = computeIoU(trk.bbox, det.bbox);
        const cDist = centerDistance(trk.bbox, det.bbox);
        if (iou >= 0.2 || cDist <= 0.18) {
          const score = iou * 2.0 + Math.max(0, 0.25 - cDist);
          pairs.push({ track: trk, detIdx: dIdx, score });
        }
      }
    }

    pairs.sort((a, b) => b.score - a.score);

    for (const pair of pairs) {
      if (matchedTrackIds.has(pair.track.trackId) || matchedDetIndices.has(pair.detIdx)) {
        continue;
      }
      matchedTrackIds.add(pair.track.trackId);
      matchedDetIndices.add(pair.detIdx);

      const det = detections[pair.detIdx];
      const trk = pair.track;
      const alpha = 0.45;

      const smoothedBox: NormalizedBoundingBox = {
        x: trk.bbox.x * (1 - alpha) + det.bbox.x * alpha,
        y: trk.bbox.y * (1 - alpha) + det.bbox.y * alpha,
        width: trk.bbox.width * (1 - alpha) + det.bbox.width * alpha,
        height: trk.bbox.height * (1 - alpha) + det.bbox.height * alpha,
      };

      const { direction, clockPosition } = classifySpatialPosition(smoothedBox);
      const { distanceMeters: rawDist, distanceSource } = resolveObstacleDistance(
        det.label,
        det.bbox,
        direction,
        clockPosition,
        ultrasonicReading,
        frameAspectRatio
      );

      const distAlpha = rawDist < trk.distanceMeters ? 0.7 : 0.5;
      const smoothedDist = Number((trk.distanceMeters * (1 - distAlpha) + rawDist * distAlpha).toFixed(2));
      trk.bbox = smoothedBox;
      trk.confidence = Number((trk.confidence * 0.4 + det.confidence * 0.6).toFixed(2));
      trk.direction = direction;
      trk.clockPosition = clockPosition;
      trk.distanceMeters = smoothedDist;
      trk.distanceSource = distanceSource;
      trk.framesTracked++;
      trk.missedFrames = 0;
      trk.lastSeenAt = timestampMs;

      trk.history.push({
        timestamp: timestampMs,
        distanceMeters: smoothedDist,
        bboxHeight: smoothedBox.height,
      });
      if (trk.history.length > 8) {
        trk.history.shift();
      }

      const { isApproaching, approachRateMps } = this.computeApproach(trk.history);
      trk.isApproaching = isApproaching;
      trk.approachRateMps = approachRateMps;

      const closingSpeedMps = userSpeed + Math.max(0, approachRateMps);
      const rawSeverity = computeSeverity(
        trk.label,
        direction,
        smoothedDist,
        closingSpeedMps,
        trk.isApproaching,
        this.config
      );
      trk.severity = this.applyHysteresis(trk, rawSeverity, timestampMs);
    }

    // Create new tracks for unmatched detections
    for (let dIdx = 0; dIdx < detections.length; dIdx++) {
      if (matchedDetIndices.has(dIdx)) continue;
      const det = detections[dIdx];
      const numId = this.nextNumericId++;
      const trackId = `trk-${numId}`;
      const { direction, clockPosition } = classifySpatialPosition(det.bbox);
      const { distanceMeters, distanceSource } = resolveObstacleDistance(
        det.label,
        det.bbox,
        direction,
        clockPosition,
        ultrasonicReading,
        frameAspectRatio
      );
      const closingSpeedMps = userSpeed; // approach rate unknown on first frame
      const severity = computeSeverity(det.label, direction, distanceMeters, closingSpeedMps, false, this.config);

      this.tracks.set(trackId, {
        trackId,
        numericId: numId,
        classId: det.classId,
        label: det.label,
        confidence: Number(det.confidence.toFixed(2)),
        bbox: { ...det.bbox },
        direction,
        clockPosition,
        distanceMeters,
        distanceSource,
        isApproaching: false,
        approachRateMps: 0,
        severity,
        framesTracked: 1,
        missedFrames: 0,
        lastSeenAt: timestampMs,
        severityHistory: [severity],
        severityLockedUntilMs: 0,
        history: [
          {
            timestamp: timestampMs,
            distanceMeters,
            bboxHeight: det.bbox.height,
          },
        ],
      });
    }

    // Age out unmatched tracks
    for (const [id, trk] of this.tracks.entries()) {
      if (!matchedTrackIds.has(id) && trk.lastSeenAt !== timestampMs) {
        trk.missedFrames++;
        if (trk.missedFrames > this.maxMissedFrames || timestampMs - trk.lastSeenAt > this.maxAgeMs) {
          this.tracks.delete(id);
        }
      }
    }

    // Return currently visible tracks sorted by urgency (severity, then closest)
    const severityOrder = { critical: 0, important: 1, info: 2 };
    return Array.from(this.tracks.values())
      .filter((t) => t.missedFrames === 0)
      .map((t) => ({
        trackId: t.trackId,
        numericId: t.numericId,
        classId: t.classId,
        label: t.label,
        confidence: t.confidence,
        bbox: { ...t.bbox },
        direction: t.direction,
        clockPosition: t.clockPosition,
        distanceMeters: t.distanceMeters,
        distanceSource: t.distanceSource,
        isApproaching: t.isApproaching,
        approachRateMps: t.approachRateMps,
        severity: t.severity,
        framesTracked: t.framesTracked,
        lastSeenAt: t.lastSeenAt,
      }))
      .sort((a, b) => {
        const sDiff = severityOrder[a.severity] - severityOrder[b.severity];
        if (sDiff !== 0) return sDiff;
        return a.distanceMeters - b.distanceMeters;
      });
  }

  /**
   * Hysteresis:
   * - a raw severity must hold for 2 of 3 frames before escalating
   * - a severity cannot drop for 1 s once reached
   */
  private applyHysteresis(
    trk: InternalTrack,
    rawSeverity: 'critical' | 'important' | 'info',
    now: number
  ): 'critical' | 'important' | 'info' {
    const { hysteresis } = this.config;
    trk.severityHistory.push(rawSeverity);
    if (trk.severityHistory.length > hysteresis.historyFrameCount) {
      trk.severityHistory.shift();
    }

    const order: Record<'critical' | 'important' | 'info', number> = { critical: 2, important: 1, info: 0 };
    const current = order[trk.severity];
    const raw = order[rawSeverity];

    // Cannot drop while locked. A higher confirmed severity may still escalate.
    if (now < trk.severityLockedUntilMs) {
      if (raw > current) {
        const holdCount = trk.severityHistory.filter((s) => order[s] >= raw).length;
        if (holdCount >= hysteresis.escalationHoldFrames) {
          trk.severityLockedUntilMs = now + hysteresis.minHoldMs;
          return rawSeverity;
        }
      }
      return trk.severity;
    }

    if (raw > current) {
      const holdCount = trk.severityHistory.filter((s) => s === rawSeverity).length;
      if (holdCount >= hysteresis.escalationHoldFrames) {
        trk.severityLockedUntilMs = now + hysteresis.minHoldMs;
        return rawSeverity;
      }
      return trk.severity;
    }

    // Lock expired: allow de-escalation to the raw severity.
    return rawSeverity;
  }

  private computeApproach(history: TrackHistorySample[]): {
    isApproaching: boolean;
    approachRateMps: number;
  } {
    if (history.length < 3) {
      return { isApproaching: false, approachRateMps: 0 };
    }
    const oldest = history[0];
    const newest = history[history.length - 1];
    const dtSec = (newest.timestamp - oldest.timestamp) / 1000;
    if (dtSec < 0.25) {
      return { isApproaching: false, approachRateMps: 0 };
    }

    const deltaDist = oldest.distanceMeters - newest.distanceMeters; // positive if moving closer
    const rateMps = deltaDist / dtSec;
    const heightGrowth = newest.bboxHeight - oldest.bboxHeight;

    const isApproaching = deltaDist > 0.14 && rateMps > 0.2 && heightGrowth > 0.01;
    return {
      isApproaching,
      approachRateMps: Number(rateMps.toFixed(2)),
    };
  }

  public getConfig(): DetectionConfig {
    return this.config;
  }

  public reset(): void {
    this.tracks.clear();
    this.nextNumericId = 1;
  }
}

export function trackedObjectsToHazards(
  tracks: TrackedObject[],
  config: DetectionConfig = DEFAULT_DETECTION_CONFIG
): HazardDetection[] {
  return tracks.map((t) => {
    const spokenDist = formatSpokenDistance(t.distanceMeters);
    const posText = t.direction === 'ahead' ? `ahead at ${t.clockPosition} o'clock` : `${t.direction} at ${t.clockPosition} o'clock`;
    const approachSuffix = t.isApproaching ? ', approaching' : '';

    return {
      id: t.trackId,
      trackId: t.trackId,
      label: t.label,
      category: mapLabelToCategory(t.label, config),
      severity: t.severity,
      distanceMeters: t.distanceMeters,
      distanceSource: t.distanceSource,
      direction: t.direction,
      clockPosition: t.clockPosition,
      action: chooseAction(t.direction, t.severity, t.isApproaching, t.bbox),
      message: `${t.label} ${posText}, ${spokenDist}${approachSuffix}`,
      confidence: t.confidence,
      timestamp: t.lastSeenAt,
      deltaMeters: t.approachRateMps,
      isApproaching: t.isApproaching,
      boundingBox: {
        x: Number((t.bbox.x * 100).toFixed(1)),
        y: Number((t.bbox.y * 100).toFixed(1)),
        width: Number((t.bbox.width * 100).toFixed(1)),
        height: Number((t.bbox.height * 100).toFixed(1)),
      },
    };
  });
}
