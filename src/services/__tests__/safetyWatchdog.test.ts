import { describe, it, expect } from 'vitest';
import { SafetyWatchdog, CAMERA_LOST_MESSAGE, CAMERA_CONNECTED_MESSAGE } from '../safetyWatchdog';
import type { CameraStatus } from '../camera/types';
import type { DetectorMetrics } from '../../types/sightCompanion';
import { speechArbiter } from '../audioService';
import { diagnosticsService } from '../diagnosticsService';

const healthyMetrics: DetectorMetrics = {
  fps: 15,
  inferenceMs: 30,
  backend: 'wasm-simd',
  inputSize: 640,
  modelInputSize: 640,
  reducedPerformanceMode: false,
  isDynamicInput: false,
  framesProcessed: 100,
  framesDropped: 0,
  modelLoaded: true,
  statusMessage: '',
};

const camera = (overrides: Partial<CameraStatus> = {}): CameraStatus => ({
  state: 'connected',
  fps: 15,
  lastFrameAgeMs: 100,
  resolution: '640x480',
  battery: null,
  rssi: null,
  ...overrides,
});

interface SpeakCall {
  text: string;
  priority?: string;
}

function mockSpeak(): { calls: SpeakCall[]; restore: () => void } {
  const calls: SpeakCall[] = [];
  const original = (speechArbiter as any).speak;
  (speechArbiter as any).speak = (text: string, options?: { priority?: string }) => {
    calls.push({ text, priority: options?.priority });
    return true;
  };
  return {
    calls,
    restore: () => {
      (speechArbiter as any).speak = original;
    },
  };
}

describe('SafetyWatchdog camera loss', () => {
  it('speaks CAMERA_LOST immediately and repeats every 10s', () => {
    const mock = mockSpeak();
    try {
      const wd = new SafetyWatchdog();
      const lost = camera({ state: 'lost', lastFrameAgeMs: 5000 });

      wd.evaluate({ isCameraActive: true, cameraStatus: lost, detectorMetrics: healthyMetrics, now: 1000 });
      expect(mock.calls.filter((c) => c.text === CAMERA_LOST_MESSAGE)).toHaveLength(1);

      // 5s later: still lost, within repeat interval -> no new announcement
      wd.evaluate({ isCameraActive: true, cameraStatus: lost, detectorMetrics: healthyMetrics, now: 6000 });
      expect(mock.calls.filter((c) => c.text === CAMERA_LOST_MESSAGE)).toHaveLength(1);

      // 10s after the first announcement -> repeats
      wd.evaluate({ isCameraActive: true, cameraStatus: lost, detectorMetrics: healthyMetrics, now: 11000 });
      expect(mock.calls.filter((c) => c.text === CAMERA_LOST_MESSAGE)).toHaveLength(2);

      // 10s after the repeat -> repeats again
      wd.evaluate({ isCameraActive: true, cameraStatus: lost, detectorMetrics: healthyMetrics, now: 21000 });
      expect(mock.calls.filter((c) => c.text === CAMERA_LOST_MESSAGE)).toHaveLength(3);
    } finally {
      mock.restore();
    }
  });

  it('speaks CAMERA_LOST when the frame goes stale beyond 1500ms', () => {
    const mock = mockSpeak();
    try {
      const wd = new SafetyWatchdog();
      const stale = camera({ state: 'connected', lastFrameAgeMs: 1600 });

      const snap = wd.evaluate({
        isCameraActive: true,
        cameraStatus: stale,
        detectorMetrics: healthyMetrics,
        now: 1000,
      });

      expect(snap.isVisionHealthy).toBe(false);
      expect(snap.isLost).toBe(true);
      expect(mock.calls.some((c) => c.text === CAMERA_LOST_MESSAGE)).toBe(true);
    } finally {
      mock.restore();
    }
  });
});

describe('SafetyWatchdog recovery', () => {
  it('speaks "Camera connected" once vision becomes healthy again', () => {
    const mock = mockSpeak();
    try {
      const wd = new SafetyWatchdog();

      wd.evaluate({
        isCameraActive: true,
        cameraStatus: camera({ state: 'lost', lastFrameAgeMs: 5000 }),
        detectorMetrics: healthyMetrics,
        now: 1000,
      });
      expect(mock.calls.some((c) => c.text === CAMERA_LOST_MESSAGE)).toBe(true);

      const snap = wd.evaluate({
        isCameraActive: true,
        cameraStatus: camera({ state: 'connected', lastFrameAgeMs: 100 }),
        detectorMetrics: healthyMetrics,
        now: 2000,
      });

      expect(snap.isVisionHealthy).toBe(true);
      expect(snap.isLost).toBe(false);
      expect(mock.calls.filter((c) => c.text === CAMERA_CONNECTED_MESSAGE)).toHaveLength(1);
    } finally {
      mock.restore();
    }
  });
});

describe('SafetyWatchdog battery / Wi-Fi cooldowns', () => {
  it('respects the low-battery cooldown', () => {
    const mock = mockSpeak();
    const t0 = 1_000_000;
    try {
      const wd = new SafetyWatchdog();
      const lowBattery = camera({ battery: 15 });

      wd.evaluate({ isCameraActive: true, cameraStatus: lowBattery, detectorMetrics: healthyMetrics, now: t0 });
      const batteryCalls = () => mock.calls.filter((c) => /battery/i.test(c.text));
      expect(batteryCalls()).toHaveLength(1);

      // 30s later, still low: within 60s cooldown and no 5% drop -> no repeat
      wd.evaluate({ isCameraActive: true, cameraStatus: lowBattery, detectorMetrics: healthyMetrics, now: t0 + 30000 });
      expect(batteryCalls()).toHaveLength(1);

      // 60s after first warning: cooldown elapsed -> repeats
      wd.evaluate({ isCameraActive: true, cameraStatus: lowBattery, detectorMetrics: healthyMetrics, now: t0 + 60000 });
      expect(batteryCalls()).toHaveLength(2);
    } finally {
      mock.restore();
    }
  });

  it('respects the weak Wi-Fi cooldown', () => {
    const mock = mockSpeak();
    const t0 = 1_000_000;
    try {
      const wd = new SafetyWatchdog();
      const weakWifi = camera({ rssi: -82 });

      wd.evaluate({ isCameraActive: true, cameraStatus: weakWifi, detectorMetrics: healthyMetrics, now: t0 });
      const wifiCalls = () => mock.calls.filter((c) => /wi-?fi/i.test(c.text));
      expect(wifiCalls()).toHaveLength(1);

      // 30s later: within 45s cooldown -> no repeat
      wd.evaluate({ isCameraActive: true, cameraStatus: weakWifi, detectorMetrics: healthyMetrics, now: t0 + 30000 });
      expect(wifiCalls()).toHaveLength(1);

      // 45s after first warning: cooldown elapsed -> repeats
      wd.evaluate({ isCameraActive: true, cameraStatus: weakWifi, detectorMetrics: healthyMetrics, now: t0 + 45000 });
      expect(wifiCalls()).toHaveLength(2);
    } finally {
      mock.restore();
    }
  });

  it('does not warn about battery/Wi-Fi when the camera is inactive', () => {
    const mock = mockSpeak();
    try {
      const wd = new SafetyWatchdog();
      wd.evaluate({
        isCameraActive: false,
        cameraStatus: camera({ battery: 5, rssi: -90 }),
        detectorMetrics: healthyMetrics,
        now: 1000,
      });
      expect(mock.calls).toHaveLength(0);
    } finally {
      mock.restore();
    }
  });
});

describe('SafetyWatchdog spoken startup messages', () => {
  it('speaks "Ready." once when the self-test completes, never the long self-test report', () => {
    const mock = mockSpeak();
    diagnosticsService.clearEntries();
    try {
      const wd = new SafetyWatchdog();
      wd.markSpeechWorking();
      const cam = camera({ state: 'connected', lastFrameAgeMs: 100, battery: 100 });

      wd.evaluate({ isCameraActive: true, cameraStatus: cam, detectorMetrics: healthyMetrics, now: 1000 });

      expect(mock.calls.filter((c) => c.text === 'Ready.')).toHaveLength(1);
      expect(mock.calls.some((c) => c.text.includes('Startup self-test passed'))).toBe(false);
      expect(mock.calls.some((c) => c.text.includes('This is an assistive aid'))).toBe(false);

      const entries = diagnosticsService.getEntries();
      expect(entries.some((e) => e.source === 'safety' && e.level === 'success' && e.message.includes('Startup self-test complete'))).toBe(true);
    } finally {
      mock.restore();
    }
  });

  it('speaks "Camera not found." once when the camera is in error state', () => {
    const mock = mockSpeak();
    try {
      const wd = new SafetyWatchdog();
      const err = camera({ state: 'error' });

      wd.evaluate({ isCameraActive: true, cameraStatus: err, detectorMetrics: healthyMetrics, now: 1000 });
      expect(mock.calls.filter((c) => c.text === 'Camera not found.')).toHaveLength(1);

      // no repeat within the failure cooldown
      wd.evaluate({ isCameraActive: true, cameraStatus: err, detectorMetrics: healthyMetrics, now: 10000 });
      expect(mock.calls.filter((c) => c.text === 'Camera not found.')).toHaveLength(1);
    } finally {
      mock.restore();
    }
  });

  it('speaks "Detector not ready." once when the model is not ready after startup grace', () => {
    const mock = mockSpeak();
    try {
      const wd = new SafetyWatchdog();
      const notReady = { ...healthyMetrics, modelLoaded: false };

      wd.evaluate({ isCameraActive: true, cameraStatus: camera({ state: 'connected', lastFrameAgeMs: 100 }), detectorMetrics: notReady, now: 1000 });
      expect(mock.calls).toHaveLength(0);

      // startup grace (4s) elapsed -> failure spoken once
      wd.evaluate({ isCameraActive: true, cameraStatus: camera({ state: 'connected', lastFrameAgeMs: 100 }), detectorMetrics: notReady, now: 5000 });
      expect(mock.calls.filter((c) => c.text === 'Detector not ready.')).toHaveLength(1);

      // no immediate repeat
      wd.evaluate({ isCameraActive: true, cameraStatus: camera({ state: 'connected', lastFrameAgeMs: 100 }), detectorMetrics: notReady, now: 10000 });
      expect(mock.calls.filter((c) => c.text === 'Detector not ready.')).toHaveLength(1);
    } finally {
      mock.restore();
    }
  });

  it('keeps the exact repeating camera-lost warning every 10s', () => {
    const mock = mockSpeak();
    try {
      const wd = new SafetyWatchdog();
      const lost = camera({ state: 'lost', lastFrameAgeMs: 5000 });

      wd.evaluate({ isCameraActive: true, cameraStatus: lost, detectorMetrics: healthyMetrics, now: 1000 });
      expect(mock.calls.filter((c) => c.text === CAMERA_LOST_MESSAGE)).toHaveLength(1);

      wd.evaluate({ isCameraActive: true, cameraStatus: lost, detectorMetrics: healthyMetrics, now: 6000 });
      expect(mock.calls.filter((c) => c.text === CAMERA_LOST_MESSAGE)).toHaveLength(1);

      wd.evaluate({ isCameraActive: true, cameraStatus: lost, detectorMetrics: healthyMetrics, now: 11000 });
      expect(mock.calls.filter((c) => c.text === CAMERA_LOST_MESSAGE)).toHaveLength(2);

      wd.evaluate({ isCameraActive: true, cameraStatus: lost, detectorMetrics: healthyMetrics, now: 21000 });
      expect(mock.calls.filter((c) => c.text === CAMERA_LOST_MESSAGE)).toHaveLength(3);
    } finally {
      mock.restore();
    }
  });

  it('recovers and speaks "Camera connected" only when vision returns after loss', () => {
    const mock = mockSpeak();
    try {
      const wd = new SafetyWatchdog();

      wd.evaluate({
        isCameraActive: true,
        cameraStatus: camera({ state: 'lost', lastFrameAgeMs: 5000 }),
        detectorMetrics: healthyMetrics,
        now: 1000,
      });
      expect(mock.calls.some((c) => c.text === CAMERA_LOST_MESSAGE)).toBe(true);

      const snap = wd.evaluate({
        isCameraActive: true,
        cameraStatus: camera({ state: 'connected', lastFrameAgeMs: 100 }),
        detectorMetrics: healthyMetrics,
        now: 2000,
      });

      expect(snap.isVisionHealthy).toBe(true);
      expect(snap.isLost).toBe(false);
      expect(mock.calls.filter((c) => c.text === CAMERA_CONNECTED_MESSAGE)).toHaveLength(1);
    } finally {
      mock.restore();
    }
  });
});