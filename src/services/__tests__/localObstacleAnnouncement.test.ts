import { describe, it, expect } from 'vitest';
import { resolveLocalObstaclesAnnouncement } from '../localObstacleAnnouncement';
import { CAMERA_LOST_MESSAGE } from '../safetyWatchdog';
import type { TrackedObject } from '../../types/sightCompanion';

const track = (overrides: Partial<TrackedObject> = {}): TrackedObject => ({
  trackId: 't1',
  numericId: 1,
  classId: 0,
  label: 'person',
  confidence: 0.9,
  bbox: { x: 0.4, y: 0.4, width: 0.2, height: 0.3 },
  direction: 'ahead',
  clockPosition: 12,
  distanceMeters: 2.4,
  distanceSource: 'bbox_estimate',
  isApproaching: false,
  approachRateMps: 0,
  severity: 'important',
  framesTracked: 5,
  lastSeenAt: 1000,
  ...overrides,
});

describe('resolveLocalObstaclesAnnouncement', () => {
  it('never claims "No known objects detected" when vision is unhealthy', () => {
    const result = resolveLocalObstaclesAnnouncement({ isVisionHealthy: false, tracks: [] });
    expect(result.text).toBe(CAMERA_LOST_MESSAGE);
    expect(result.priority).toBe('critical');
    expect(result.text).not.toMatch(/no known objects detected/i);
  });

  it('says "No known objects detected" only when healthy with zero tracks', () => {
    const result = resolveLocalObstaclesAnnouncement({ isVisionHealthy: true, tracks: [] });
    expect(result.text).toBe('No known objects detected');
    expect(result.priority).toBe('important');
  });

  it('lists nearby tracks with "about X metres" phrasing when healthy', () => {
    const result = resolveLocalObstaclesAnnouncement({
      isVisionHealthy: true,
      tracks: [track({ label: 'bench', distanceMeters: 3.2, isApproaching: true })],
    });
    expect(result.text).toContain('bench');
    expect(result.text).toMatch(/about \d+(\.\d)? metres/);
    expect(result.text).toContain('approaching');
  });
});