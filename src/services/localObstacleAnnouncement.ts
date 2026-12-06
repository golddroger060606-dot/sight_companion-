import type { TrackedObject } from '../types/sightCompanion';
import { formatSpokenDistance } from './distanceEstimator';
import { CAMERA_LOST_MESSAGE } from './safetyWatchdog';

export interface LocalObstacleAnnouncement {
  text: string;
  priority: 'critical' | 'important';
}

/**
 * Builds the spoken summary for the "what is around me" request.
 *
 * Safety gate: when vision is not healthy (stale/lost frame or detector not
 * running) the caller must NOT claim the scene is empty. In that case we speak
 * the camera-lost warning instead of "No known objects detected".
 */
export function resolveLocalObstaclesAnnouncement(params: {
  isVisionHealthy: boolean;
  tracks: TrackedObject[];
}): LocalObstacleAnnouncement {
  const { isVisionHealthy, tracks } = params;

  if (!isVisionHealthy) {
    return { text: CAMERA_LOST_MESSAGE, priority: 'critical' };
  }

  if (tracks.length === 0) {
    return { text: 'No known objects detected', priority: 'important' };
  }

  const summary = tracks
    .slice(0, 3)
    .map(
      (t) =>
        `${t.label} ${t.direction} at ${t.clockPosition} o'clock, ${formatSpokenDistance(t.distanceMeters)}${
          t.isApproaching ? ', approaching' : ''
        }`
    )
    .join('. ');

  return { text: summary, priority: 'important' };
}