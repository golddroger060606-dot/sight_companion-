import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { ObjectTracker, computeSeverity, trackedObjectsToHazards } from '../services/objectTracker';
import { DEFAULT_MODEL_CONFIG } from '../services/modelConfig';
import type { RawYoloDetection } from '../types/sightCompanion';

const CSV_PATH = fileURLToPath(new URL('../../scripts/gt_sample.csv', import.meta.url));
const USER_SPEED_MPS = 1.0;
const CONTACT_ZONE_M = 1.5;

/** Inverse of estimateDistanceFromBbox: bbox height that yields distM (default focalNorm 0.9). */
function bboxHeightFor(label: string, distM: number): number {
  const ref = DEFAULT_MODEL_CONFIG.referenceSizes[label.toLowerCase()] ?? DEFAULT_MODEL_CONFIG.defaultReferenceSize;
  const focalNorm = 0.9;
  const h = (ref.heightM * focalNorm) / Math.max(distM, 0.1);
  return Math.max(0.03, Math.min(0.98, h));
}

const classIdByLabel: Record<string, number> = {};
function classIdFor(label: string): number {
  if (!(label in classIdByLabel)) {
    classIdByLabel[label] = Object.keys(classIdByLabel).length;
  }
  return classIdByLabel[label];
}

interface CsvRow {
  timeMs: number;
  label: string;
  distM: number;
  approachRateMps: number;
}

function loadCsv(path: string): CsvRow[] {
  const text = readFileSync(path, 'utf8');
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0].split(',').map((h) => h.trim());
  const idx = (name: string) => header.indexOf(name);
  return lines.slice(1).map((line) => {
    const cols = line.split(',').map((c) => c.trim());
    return {
      timeMs: Number(cols[idx('timeMs')]),
      label: cols[idx('label')],
      distM: Number(cols[idx('distM')]),
      approachRateMps: Number(cols[idx('approachRateMps')] ?? 0),
    };
  });
}

function makeDetection(row: CsvRow, t: number): RawYoloDetection {
  return {
    classId: classIdFor(row.label),
    label: row.label,
    confidence: 0.9,
    bbox: {
      x: 0.4,
      y: 0.4,
      width: 0.2,
      height: bboxHeightFor(row.label, row.distM),
    },
  };
}

interface WarningEvent {
  trackId: string;
  label: string;
  timeMs: number;
  distM: number;
  severity: 'critical' | 'important';
}

interface TrackGroundTruth {
  label: string;
  rows: CsvRow[];
  contacted: boolean; // entered <= 1.5 m with closing speed > 0
  contactTimeMs: number | null;
}

describe('Replay harness (SYNTHETIC — no real camera/video)', () => {
  it('replays ground-truth CSV and reports warning timeliness metrics', () => {
    const rows = loadCsv(CSV_PATH);
    expect(rows.length).toBeGreaterThan(0);

    const tracker = new ObjectTracker(DEFAULT_MODEL_CONFIG);
    const byLabel = new Map<string, TrackGroundTruth>();
    const warnings: WarningEvent[] = [];
    const warnedTracks = new Set<string>();

    const sortedTimes = Array.from(new Set(rows.map((r) => r.timeMs))).sort((a, b) => a - b);
    const t0 = sortedTimes[0];
    const lastT = sortedTimes[sortedTimes.length - 1];

    const startWall = performance.now();
    for (const timeMs of sortedTimes) {
      const frameRows = rows.filter((r) => r.timeMs === timeMs);
      const dets = frameRows.map((r) => makeDetection(r, r.timeMs));
      const tracks = tracker.update(dets, timeMs, null, 16 / 9, USER_SPEED_MPS);

      const hazards = trackedObjectsToHazards(tracks, tracker.getConfig());

      // Ground-truth bookkeeping per label
      for (const row of frameRows) {
        let gt = byLabel.get(row.label);
        if (!gt) {
          gt = { label: row.label, rows: [], contacted: false, contactTimeMs: null };
          byLabel.set(row.label, gt);
        }
        gt.rows.push(row);
        const closingSpeed = Math.max(0, USER_SPEED_MPS + row.approachRateMps);
        if (closingSpeed > 0 && row.distM <= CONTACT_ZONE_M) {
          gt.contacted = true;
          const contact = row.timeMs + (row.distM / closingSpeed) * 1000;
          gt.contactTimeMs = gt.contactTimeMs == null ? contact : Math.min(gt.contactTimeMs, contact);
        }
      }

      // Warning events: first important and first critical per track
      for (const h of hazards) {
        if (h.severity === 'critical' || h.severity === 'important') {
          const trackId = h.trackId ?? h.id;
          const warnKey = `${trackId}:${h.severity}`;
          if (!warnedTracks.has(warnKey)) {
            warnedTracks.add(warnKey);
            warnings.push({
              trackId,
              label: h.label,
              timeMs: h.timestamp,
              distM: h.distanceMeters,
              severity: h.severity,
            });
          }
        }
      }
    }
    const wallMs = performance.now() - startWall;
    const simulatedFps = rows.length / (wallMs / 1000);

    // False alerts: warnings the ground truth says were not warranted (info severity at true state)
    let falseAlerts = 0;
    for (const w of warnings) {
      const row = rows.find((r) => r.label === w.label && r.timeMs === w.timeMs);
      if (!row) continue;
      const gtSeverity = computeSeverity(
        row.label,
        'ahead',
        row.distM,
        Math.max(0, USER_SPEED_MPS + row.approachRateMps),
        row.approachRateMps > 0.2,
        DEFAULT_MODEL_CONFIG
      );
      if (gtSeverity === 'info') falseAlerts++;
    }

    const durationMin = Math.max(1, (lastT - t0)) / 60000;
    const falseAlertsPerMin = falseAlerts / durationMin;

    // Missed hazards: entered contact zone without ever a critical warning
    let missed = 0;
    const missedLabels: string[] = [];
    for (const [label, gt] of byLabel) {
      if (!gt.contacted) continue;
      const hadCritical = warnings.some((w) => w.label === label && w.severity === 'critical');
      if (!hadCritical) {
        missed++;
        missedLabels.push(label);
      }
    }

    const firstWarning = warnings[0];
    const timeToFirstWarning = firstWarning ? firstWarning.timeMs - t0 : null;

    // Lead time: contact time of the warned track vs warning time (best estimate per track)
    let bestLeadMs: number | null = null;
    for (const w of warnings) {
      const gt = byLabel.get(w.label);
      if (gt?.contactTimeMs != null) {
        const lead = gt.contactTimeMs - w.timeMs;
        if (bestLeadMs == null || lead < bestLeadMs) bestLeadMs = lead;
      }
    }

    // ---- REPORT ----
    console.log('\n================================================================================');
    console.log('REPLAY HARNESS REPORT — SYNTHETIC (simulated frames from scripts/gt_sample.csv)');
    console.log('No real camera, video, or ultrasonic hardware was used in this environment.');
    console.log('All numbers below are simulation results, not device measurements.\n');
    console.table({
      'Scenario duration (s)': ((lastT - t0) / 1000).toFixed(2),
      'Frames replayed': rows.length,
      'Simulated processing FPS': simulatedFps.toFixed(2),
      'User speed (m/s)': USER_SPEED_MPS.toFixed(2),
      'Time to first warning (ms)': timeToFirstWarning == null ? 'none' : timeToFirstWarning,
      'First warning lead time before contact (ms)': bestLeadMs == null ? 'n/a' : bestLeadMs.toFixed(1),
      'False alerts': falseAlerts,
      'False alerts per minute': falseAlertsPerMin.toFixed(2),
      'Missed hazards (contacted without critical warning)': missed,
      'Missed hazard labels': missedLabels.join(', ') || 'none',
    });
    console.log('\nWarning events:');
    console.table(
      warnings.map((w) => ({
        t: w.timeMs,
        label: w.label,
        severity: w.severity,
        estDistM: w.distM,
      }))
    );
    console.log('\nGround truth:');
    console.table(
      Array.from(byLabel.values()).map((g) => ({
        label: g.label,
        rows: g.rows.length,
        minDistM: Math.min(...g.rows.map((r) => r.distM)).toFixed(2),
        contacted: g.contacted,
        contactTimeMs: g.contactTimeMs == null ? 'n/a' : g.contactTimeMs,
      }))
    );
    console.log('================================================================================\n');

    // Sanity assertions on the simulated pipeline
    expect(timeToFirstWarning).not.toBeNull();
    expect(timeToFirstWarning).toBeGreaterThan(0);
    // Approaching person and car should never miss a critical warning before contact
    expect(missedLabels).not.toContain('person');
    expect(missedLabels).not.toContain('car');
    // Static distant bench must not generate false alerts
    expect(falseAlerts).toBe(0);
    expect(simulatedFps).toBeGreaterThan(0);
  });
});
