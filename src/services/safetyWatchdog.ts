import type { DetectorMetrics } from '../types/sightCompanion';
import type { CameraStatus } from './camera/types';
import { speechArbiter } from './audioService';

export const CAMERA_LOST_MESSAGE = 'Camera lost. I cannot see. Please stop and use your cane.';
export const CAMERA_CONNECTED_MESSAGE = 'Camera connected';
export const FIRST_RUN_DISCLAIMER_TEXT =
  'This is an assistive aid, not a replacement for a cane or guide dog.';

export interface StartupSelfTestState {
  speechWorking: boolean;
  cameraFound: boolean;
  frameReceived: boolean;
  modelLoaded: boolean;
  completed: boolean;
}

export interface SafetyWatchdogSnapshot {
  isVisionHealthy: boolean;
  isLost: boolean;
  selfTest: StartupSelfTestState;
  lowBatteryWarning: boolean;
  weakWifiWarning: boolean;
}

const LOST_REPEAT_INTERVAL_MS = 10000;
const BATTERY_COOLDOWN_MS = 60000;
const RSSI_COOLDOWN_MS = 45000;
const INITIAL_CONNECT_GRACE_MS = 4000;

export class SafetyWatchdog {
  private isLost = false;
  private lastLostSpokenAt = 0;
  private cameraStartedAt = 0;
  private wasCameraActive = false;

  private lastBatteryWarnAt = 0;
  private lastWarnedBatteryLevel: number | null = null;
  private lastRssiWarnAt = 0;

  private selfTest: StartupSelfTestState = {
    speechWorking: false,
    cameraFound: false,
    frameReceived: false,
    modelLoaded: false,
    completed: false,
  };

  public markSpeechWorking(): void {
    this.selfTest.speechWorking = true;
  }

  public getSelfTestState(): StartupSelfTestState {
    return { ...this.selfTest };
  }

  public resetSession(): void {
    this.isLost = false;
    this.lastLostSpokenAt = 0;
    this.cameraStartedAt = 0;
    this.wasCameraActive = false;
    this.lastBatteryWarnAt = 0;
    this.lastWarnedBatteryLevel = null;
    this.lastRssiWarnAt = 0;
  }

  public evaluate(params: {
    isCameraActive: boolean;
    cameraStatus: CameraStatus;
    detectorMetrics: DetectorMetrics;
    now?: number;
  }): SafetyWatchdogSnapshot {
    const { isCameraActive, cameraStatus, detectorMetrics, now = Date.now() } = params;

    if (!isCameraActive) {
      this.wasCameraActive = false;
      this.isLost = false;
      this.lastLostSpokenAt = 0;
      return {
        isVisionHealthy: false,
        isLost: false,
        selfTest: this.getSelfTestState(),
        lowBatteryWarning: false,
        weakWifiWarning: false,
      };
    }

    if (!this.wasCameraActive) {
      this.wasCameraActive = true;
      this.cameraStartedAt = now;
      this.isLost = false;
      this.lastLostSpokenAt = 0;
    }

    const cameraConnected = cameraStatus.state === 'connected';
    const frameFresh = cameraStatus.lastFrameAgeMs < 1500;
    const modelLoaded = detectorMetrics.modelLoaded;
    const modelError = detectorMetrics.backend === 'error';
    const detectorRunning = modelLoaded && !modelError;

    // Update startup self-test milestones
    if (cameraConnected || cameraStatus.battery != null || cameraStatus.rssi != null) {
      this.selfTest.cameraFound = true;
    }
    if (frameFresh) {
      this.selfTest.frameReceived = true;
    }
    if (modelLoaded) {
      this.selfTest.modelLoaded = true;
    }

    if (
      !this.selfTest.completed &&
      this.selfTest.speechWorking &&
      this.selfTest.cameraFound &&
      this.selfTest.frameReceived &&
      this.selfTest.modelLoaded
    ) {
      this.selfTest.completed = true;
      speechArbiter.speak(
        'Startup self-test passed: camera found, frame received, model loaded, speech working.',
        { priority: 'important', bypassCooldown: true }
      );
    }

    const isVisionHealthy = cameraConnected && frameFresh && detectorRunning;

    const explicitFailure =
      modelError ||
      cameraStatus.state === 'lost' ||
      cameraStatus.state === 'stale' ||
      cameraStatus.state === 'error' ||
      (cameraConnected && !frameFresh);

    const startupTimedOut =
      !isVisionHealthy && now - this.cameraStartedAt >= INITIAL_CONNECT_GRACE_MS;

    if (explicitFailure || startupTimedOut) {
      if (!this.isLost) {
        this.isLost = true;
        this.lastLostSpokenAt = now;
        speechArbiter.speak(CAMERA_LOST_MESSAGE, {
          priority: 'critical',
          bypassCooldown: true,
        });
      } else if (now - this.lastLostSpokenAt >= LOST_REPEAT_INTERVAL_MS) {
        this.lastLostSpokenAt = now;
        speechArbiter.speak(CAMERA_LOST_MESSAGE, {
          priority: 'critical',
          bypassCooldown: true,
        });
      }
    } else if (isVisionHealthy && this.isLost) {
      this.isLost = false;
      this.lastLostSpokenAt = 0;
      speechArbiter.speak(CAMERA_CONNECTED_MESSAGE, {
        priority: 'important',
        bypassCooldown: true,
      });
    }

    // Battery warning from /status
    let lowBatteryWarning = false;
    if (typeof cameraStatus.battery === 'number') {
      if (cameraStatus.battery <= 20) {
        lowBatteryWarning = true;
        const droppedEnough =
          this.lastWarnedBatteryLevel !== null &&
          this.lastWarnedBatteryLevel - cameraStatus.battery >= 5;
        if (now - this.lastBatteryWarnAt >= BATTERY_COOLDOWN_MS || droppedEnough) {
          this.lastBatteryWarnAt = now;
          this.lastWarnedBatteryLevel = cameraStatus.battery;
          const isCrit = cameraStatus.battery <= 10;
          speechArbiter.speak(
            isCrit
              ? `Critical: camera battery at ${cameraStatus.battery} percent. Charge soon.`
              : `Warning: camera battery low at ${cameraStatus.battery} percent.`,
            { priority: isCrit ? 'critical' : 'important', bypassCooldown: true }
          );
        }
      } else {
        this.lastWarnedBatteryLevel = null;
      }
    }

    // Weak Wi-Fi RSSI warning from /status
    let weakWifiWarning = false;
    if (typeof cameraStatus.rssi === 'number' && cameraStatus.rssi <= -75) {
      weakWifiWarning = true;
      if (now - this.lastRssiWarnAt >= RSSI_COOLDOWN_MS) {
        this.lastRssiWarnAt = now;
        speechArbiter.speak(
          `Warning: weak camera Wi-Fi signal, ${cameraStatus.rssi} dBm.`,
          { priority: 'important', bypassCooldown: true }
        );
      }
    }

    return {
      isVisionHealthy,
      isLost: this.isLost,
      selfTest: this.getSelfTestState(),
      lowBatteryWarning,
      weakWifiWarning,
    };
  }
}

export const safetyWatchdog = new SafetyWatchdog();
