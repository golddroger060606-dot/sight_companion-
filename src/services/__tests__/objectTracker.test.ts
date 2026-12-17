import { describe, it, expect } from 'vitest';
import { ObjectTracker, computeSeverity, trackedObjectsToHazards } from '../objectTracker';
import type { DetectionConfig } from '../detectionConfig';
import { DEFAULT_DETECTION_CONFIG } from '../detectionConfig';
import type { RawYoloDetection } from '../../types/sightCompanion';

const det = (overrides: Partial<RawYoloDetection> = {}): RawYoloDetection => ({
  classId: 0,
  label: 'person',
  confidence: 0.9,
  bbox: { x: 0.4, y: 0.4, width: 0.2, height: 0.3 },
  ...overrides,
});

// focalNorm 0.9, person ref height 1.7 m -> dist = 1.53 / bboxHeight
const bboxForDistance = (distM: number) => ({
  x: 0.4,
  y: 0.4,
  width: 0.2,
  height: Number(((1.7 * 0.9) / distM).toFixed(4)),
});

describe('computeSeverity (time-to-contact)', () => {
  const cfg: DetectionConfig = DEFAULT_DETECTION_CONFIG;

  it('person ahead at exactly 3s TTC is critical (1.0 m/s user speed)', () => {
    expect(computeSeverity('person', 'ahead', 3.0, 1.0, false, cfg)).toBe('critical');
  });

  it('person ahead at exactly 6s TTC is important', () => {
    expect(computeSeverity('person', 'ahead', 6.0, 1.0, false, cfg)).toBe('important');
  });

  it('person ahead beyond important TTC is info', () => {
    expect(computeSeverity('person', 'ahead', 7.0, 1.0, false, cfg)).toBe('info');
  });

  it('any obstacle ahead under 1.5 m is critical regardless of TTC', () => {
    expect(computeSeverity('person', 'ahead', 1.0, 0.1, false, cfg)).toBe('critical');
  });

  it('vehicle ahead at exactly 6s TTC is critical', () => {
    expect(computeSeverity('car', 'ahead', 6.0, 1.0, false, cfg)).toBe('critical');
  });

  it('vehicle ahead at exactly 10s TTC is important', () => {
    expect(computeSeverity('car', 'ahead', 10.0, 1.0, false, cfg)).toBe('important');
  });

  it('vehicle ahead beyond 10s TTC is info', () => {
    expect(computeSeverity('car', 'ahead', 11.0, 1.0, false, cfg)).toBe('info');
  });

  it('vehicle under 1.5 m ahead is critical even with zero closing speed', () => {
    expect(computeSeverity('car', 'ahead', 1.0, 0.0, false, cfg)).toBe('critical');
  });

  it('approach rate adds to closing speed (earlier warning)', () => {
    // 6 m ahead, user 1.0 m/s + object approaching 1.0 m/s = 2 m/s -> TTC 3 s -> critical
    expect(computeSeverity('person', 'ahead', 6.0, 2.0, false, cfg)).toBe('critical');
  });

  it('flank obstacle under 0.9 m is critical', () => {
    expect(computeSeverity('person', 'left', 0.8, 1.0, false, cfg)).toBe('critical');
  });

  it('flank obstacle at 1.2 m is important', () => {
    expect(computeSeverity('person', 'right', 1.2, 1.0, false, cfg)).toBe('important');
  });

  it('flank obstacle at 3 m is info', () => {
    expect(computeSeverity('person', 'left', 3.0, 1.0, false, cfg)).toBe('info');
  });

  it('unknown class is treated as obstacle; vehicle classes from config', () => {
    const custom: DetectionConfig = {
      ...DEFAULT_DETECTION_CONFIG,
      classes: { vehicle: ['car'], person: [] },
    };
    expect(computeSeverity('cattle', 'ahead', 6.0, 1.0, false, custom)).toBe('important');
    expect(computeSeverity('car', 'ahead', 6.0, 1.0, false, custom)).toBe('critical');
  });

  it('user speed is clamped to 0.5-2.0 m/s', () => {
    // 10 km/h = 2.78 m/s clamped to 2.0: 6 m / 2.0 = 3 s -> critical for a person
    expect(computeSeverity('person', 'ahead', 6.0, 2.78, false, cfg)).toBe('critical');
  });
});

describe('ObjectTracker hysteresis', () => {
  const t0 = 1000;

  it('escalates only after a severity holds for 2 of 3 frames, and holds for 1 s before dropping', () => {
    const tracker = new ObjectTracker(DEFAULT_DETECTION_CONFIG);

    // 5 m -> important (5 s TTC). New track takes the raw severity immediately.
    let tracks = tracker.update([det({ bbox: bboxForDistance(5) })], t0, null);
    expect(tracks[0]?.severity).toBe('important');

    // 5 m again -> important raw; current already important.
    tracks = tracker.update([det({ bbox: bboxForDistance(5) })], t0 + 1000, null);
    expect(tracks[0]?.severity).toBe('important');

    // 2 m -> smoothed ~2.9 m with approach rate -> critical raw; history [important, important, critical]
    // -> critical holds only 1 of 3, so no escalation yet.
    tracks = tracker.update([det({ bbox: bboxForDistance(2) })], t0 + 2000, null);
    expect(tracks[0]?.severity).toBe('important');

    // 2 m again -> critical raw; history [important, critical, critical] -> escalate to critical.
    tracks = tracker.update([det({ bbox: bboxForDistance(2) })], t0 + 3000, null);
    expect(tracks[0]?.severity).toBe('critical');

    // Raw drops to 8 m (info) within the 1 s hold -> must stay critical.
    tracks = tracker.update([det({ bbox: bboxForDistance(8) })], t0 + 3500, null);
    expect(tracks[0]?.severity).toBe('critical');

    // Hold expired -> drops to info.
    tracks = tracker.update([det({ bbox: bboxForDistance(8) })], t0 + 4100, null);
    expect(tracks[0]?.severity).toBe('info');
  });
});

describe('ObjectTracker ID stability', () => {
  const person = det({ bbox: { x: 0.45, y: 0.4, width: 0.2, height: 0.3 } });

  it('keeps the same trackId and numericId across frames for the same object', () => {
    const tracker = new ObjectTracker(DEFAULT_DETECTION_CONFIG);
    const t1 = tracker.update([person], 1000, null)[0];
    expect(t1).toBeDefined();
    const id1 = t1!.trackId;
    const num1 = t1!.numericId;

    const t2 = tracker.update([person], 1100, null)[0];
    expect(t2!.trackId).toBe(id1);
    expect(t2!.numericId).toBe(num1);
    expect(t2!.framesTracked).toBe(2);

    const t3 = tracker.update([person], 1200, null)[0];
    expect(t3!.trackId).toBe(id1);
    expect(t3!.numericId).toBe(num1);
  });

  it('assigns incrementing numeric ids to new tracks', () => {
    const tracker = new ObjectTracker(DEFAULT_DETECTION_CONFIG);
    const first = tracker.update([det({ label: 'person' })], 1000, null)[0]!.numericId;
    const second = tracker.update([det({ label: 'car', classId: 1 })], 1000, null)[0]!.numericId;
    expect(second).toBe(first + 1);
  });

  it('trackedObjectsToHazards maps category and severity', () => {
    const tracker = new ObjectTracker(DEFAULT_DETECTION_CONFIG);
    const tracks = tracker.update([det({ label: 'car' })], 1000, null);
    const hazards = trackedObjectsToHazards(tracks, tracker.getConfig());
    expect(hazards[0].category).toBe('vehicle');
    expect(hazards[0].timestamp).toBe(1000);
  });
});
