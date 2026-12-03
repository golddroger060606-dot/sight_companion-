import type {
  HazardDetection,
  NormalizedBoundingBox,
  RawYoloDetection,
  TrackedObject,
  UltrasonicReading,
  VisionDirection,
} from '../types/sightCompanion';
import { formatSpokenDistance, resolveObstacleDistance } from './distanceEstimator';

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
}

const VEHICLE_CLASSES = new Set(['car', 'truck', 'bus', 'motorcycle', 'bicycle', 'train']);
const PERSON_CLASSES = new Set(['person']);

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

export function computeSeverity(
  label: string,
  direction: VisionDirection,
  distanceMeters: number,
  isApproaching: boolean
): 'critical' | 'important' | 'info' {
  const lower = label.toLowerCase();
  const isVehicle = VEHICLE_CLASSES.has(lower);

  if (isVehicle) {
    if (direction === 'ahead' && (distanceMeters <= 3.0 || (isApproaching && distanceMeters <= 5.0))) {
      return 'critical';
    }
    if (distanceMeters <= 4.5 || isApproaching) {
      return 'important';
    }
    return 'info';
  }

  if (direction === 'ahead') {
    if (distanceMeters <= 1.3 || (isApproaching && distanceMeters <= 2.0)) {
      return 'critical';
    }
    if (distanceMeters <= 2.8 || isApproaching) {
      return 'important';
    }
    return 'info';
  }

  // Left or right flanks
  if (distanceMeters <= 0.9 || (isApproaching && distanceMeters <= 1.5)) {
    return 'critical';
  }
  if (distanceMeters <= 1.8) {
    return 'important';
  }
  return 'info';
}

function mapLabelToCategory(label: string): HazardDetection['category'] {
  const lower = label.toLowerCase();
  if (PERSON_CLASSES.has(lower)) return 'person';
  if (VEHICLE_CLASSES.has(lower)) return 'vehicle';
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

  public update(
    detections: RawYoloDetection[],
    timestampMs: number,
    ultrasonicReading: UltrasonicReading | null,
    frameAspectRatio: number = 16 / 9
  ): TrackedObject[] {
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
      trk.severity = computeSeverity(trk.label, direction, smoothedDist, isApproaching);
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
      const severity = computeSeverity(det.label, direction, distanceMeters, false);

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

  public reset(): void {
    this.tracks.clear();
  }
}

export function trackedObjectsToHazards(tracks: TrackedObject[]): HazardDetection[] {
  return tracks.map((t) => {
    const spokenDist = formatSpokenDistance(t.distanceMeters);
    const posText = t.direction === 'ahead' ? `ahead at ${t.clockPosition} o'clock` : `${t.direction} at ${t.clockPosition} o'clock`;
    const approachSuffix = t.isApproaching ? ', approaching' : '';

    return {
      id: t.trackId,
      trackId: t.trackId,
      label: t.label,
      category: mapLabelToCategory(t.label),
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
