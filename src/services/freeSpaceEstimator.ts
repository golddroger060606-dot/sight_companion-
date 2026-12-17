/**
 * Experimental free-space / unknown-obstacle layer (OFF by default).
 *
 * Produces a lightweight monocular free-space estimate from the tracked
 * bounding boxes: for each of left / ahead / right bands it reports the
 * distance to the nearest tracked object whose box overlaps the band.
 * `null` means no object was observed in that band — it is deliberately NOT
 * reported as "clear", because a monocular estimate cannot prove the path is
 * clear (glass doors, thin poles, holes, and drop-offs are invisible).
 *
 * If the central corridor clear distance is below the TTC threshold, the
 * caller warns "Something ahead, about X metres" even when the detector class
 * is unknown. The ultrasonic bridge remains the preferred central-beam
 * distance when fresh.
 */

import type { TrackedObject } from '../types/sightCompanion';

export interface FreeSpaceEstimate {
  /** Distance (m) to nearest object in the left band, or null if unobserved. */
  leftM: number | null;
  /** Distance (m) to nearest object in the central corridor, or null. */
  aheadM: number | null;
  /** Distance (m) to nearest object in the right band, or null. */
  rightM: number | null;
  /** Alias of aheadM: clear distance of the central corridor. */
  centralClearDistanceMeters: number | null;
  updatedAt: number;
}

const DEFAULT_CENTRAL_MIN_X = 0.33;
const DEFAULT_CENTRAL_MAX_X = 0.67;

export function estimateFreeSpace(
  tracks: TrackedObject[],
  centralMinX: number = DEFAULT_CENTRAL_MIN_X,
  centralMaxX: number = DEFAULT_CENTRAL_MAX_X
): FreeSpaceEstimate {
  const now = Date.now();
  const best: { left: number; ahead: number; right: number } = {
    left: Infinity,
    ahead: Infinity,
    right: Infinity,
  };

  for (const t of tracks) {
    const cx = t.bbox.x + t.bbox.width * 0.5;
    const band: 'left' | 'ahead' | 'right' =
      cx < centralMinX ? 'left' : cx > centralMaxX ? 'right' : 'ahead';
    if (Number.isFinite(t.distanceMeters) && t.distanceMeters > 0 && t.distanceMeters < best[band]) {
      best[band] = t.distanceMeters;
    }
  }

  const leftM = best.left === Infinity ? null : best.left;
  const aheadM = best.ahead === Infinity ? null : best.ahead;
  const rightM = best.right === Infinity ? null : best.right;

  return {
    leftM,
    aheadM,
    rightM,
    centralClearDistanceMeters: aheadM,
    updatedAt: now,
  };
}

/**
 * Whether the central corridor is close enough to warrant an unknown-obstacle
 * warning, based on time-to-contact at the user's walking speed.
 */
export function centralCorridorBelowTtcThreshold(
  centralClearDistanceMeters: number | null,
  userSpeedMps: number,
  ttcThresholdSec: number
): boolean {
  if (centralClearDistanceMeters === null || !Number.isFinite(centralClearDistanceMeters)) return false;
  if (centralClearDistanceMeters <= 0) return true;
  const speed = Math.max(0.1, userSpeedMps);
  return centralClearDistanceMeters / speed <= ttcThresholdSec;
}
