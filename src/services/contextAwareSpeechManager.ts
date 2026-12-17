import {
  type DetectionConfig,
  DEFAULT_DETECTION_CONFIG,
} from './detectionConfig';
import type { HazardDetection, UserPreferences } from '../types/sightCompanion';
import { speechArbiter, type SpeechPriority } from './audioService';
import { formatSpokenDistance } from './distanceEstimator';
import { diagnosticsService } from './diagnosticsService';

interface TrackedAnnouncementState {
  trackKey: string;
  label: string;
  lastDistance: number;
  lastSpokenTime: number;
  lastSpokenDistance: number;
  lastSeverity: string;
}

const PER_OBJECT_COOLDOWN_MS = {
  critical: 8000,
  important: 15000,
  ambient: 25000,
};

const LATENCY_TARGET_MS = 700;

/**
 * Local Spatial & Obstacle Warning Engine
 *
 * Driven exclusively by on-device YOLO tracking + calibrated distance/ultrasonic fusion.
 * Enforces per-object cooldowns, verbosity levels, priority queueing, and "about X metres" phrasing.
 *
 * Speech latency: detection-to-speech latency (frame timestamp to utterance start) is measured
 * for every spoken alert, logged to Diagnostics, and exposed via getLastSpeechLatencyMs().
 * Target: < 700 ms from frame to speech start.
 */
class ContextAwareSpeechManager {
  private announcedTracks: Map<string, TrackedAnnouncementState> = new Map();
  private currentActiveGoal: string | null = null;
  private lastGlobalWarningTime = 0;
  private lastSpeechLatencyMs: number | null = null;
  private config: DetectionConfig = DEFAULT_DETECTION_CONFIG;

  public setModelConfig(config: DetectionConfig) {
    this.config = config;
  }

  public getLastSpeechLatencyMs(): number | null {
    return this.lastSpeechLatencyMs;
  }

  public setActiveGoal(goal: string | null) {
    this.currentActiveGoal = goal ? goal.toLowerCase().trim() : null;
  }

  public getActiveGoal(): string | null {
    return this.currentActiveGoal;
  }

  public formatHazardSpeech(
    hazard: HazardDetection,
    verbosity: UserPreferences['verbosity'] = 'standard'
  ): string {
    const spokenDist = formatSpokenDistance(hazard.distanceMeters);
    const clockPart = hazard.clockPosition ? `${hazard.clockPosition} o'clock` : hazard.direction;
    const isCritical = hazard.severity === 'critical' || hazard.distanceMeters <= 1.2;

    if (this.currentActiveGoal && hazard.label.toLowerCase().includes(this.currentActiveGoal)) {
      return `${hazard.label}, ${hazard.direction} at ${clockPart}, ${spokenDist}.`;
    }

    // Critical alerts use very short, preemptive phrases: "Stop. Person ahead."
    if (isCritical) {
      const approachWord = hazard.isApproaching ? ' approaching' : '';
      if (verbosity === 'minimal') {
        return `Stop. ${hazard.label}${approachWord}.`;
      }
      return `Stop. ${hazard.label}${approachWord} ${hazard.direction}.`;
    }

    if (verbosity === 'minimal') {
      return `${hazard.label}, ${spokenDist}.`;
    }

    if (verbosity === 'detailed') {
      const approachWord = hazard.isApproaching ? ' approaching' : '';
      const confPct = Math.round(hazard.confidence * 100);
      return `${hazard.isApproaching ? 'Caution. ' : ''}${hazard.label}${approachWord} ${hazard.direction} at ${clockPart}, ${spokenDist}, ${confPct} percent confidence.`;
    }

    // Standard verbosity
    if (hazard.isApproaching) {
      return `Caution. ${hazard.label} approaching ${hazard.direction} at ${clockPart}, ${spokenDist}.`;
    }
    return `${hazard.label} ${hazard.direction} at ${clockPart}, ${spokenDist}.`;
  }

  public evaluateAndSpeak(
    hazards: HazardDetection[],
    options: {
      speechRate?: number;
      verbosity?: UserPreferences['verbosity'];
      isUserInteracting?: boolean;
      userVelocityKmh?: number | null;
      isVisionHealthy?: boolean;
    } = {}
  ): boolean {
    const {
      speechRate = 1.0,
      verbosity = 'standard',
      isUserInteracting = false,
      userVelocityKmh = null,
      isVisionHealthy = true,
    } = options;

    if (isUserInteracting || !isVisionHealthy) {
      return false;
    }

    const now = Date.now();
    for (const [k, state] of this.announcedTracks.entries()) {
      if (now - state.lastSpokenTime > 30000) {
        this.announcedTracks.delete(k);
      }
    }

    const isStandingStill = userVelocityKmh !== null && userVelocityKmh <= 0.5;

    const isVehicle = (label: string) => this.config.classes.vehicle.includes(label.toLowerCase());

    const relevantHazards = hazards.filter((h) => {
      if (h.confidence < 0.4) return false;
      if (this.currentActiveGoal && h.label.toLowerCase().includes(this.currentActiveGoal)) {
        return true;
      }
      if (h.severity === 'critical' || h.isApproaching) {
        return true;
      }
      // Vehicles are announced from the earliest reliable distance so the user
      // gets maximum lead time, up to the configured announce range.
      if (
        isVehicle(h.label) &&
        h.distanceMeters <= this.config.vehicleAnnounceMaxDistanceM &&
        h.severity !== 'info'
      ) {
        return true;
      }
      if (!isStandingStill && h.distanceMeters <= 2.8 && (h.direction === 'ahead' || h.severity === 'important')) {
        return true;
      }
      if (verbosity === 'detailed' && h.distanceMeters <= 4.0) {
        return true;
      }
      return false;
    });

    if (relevantHazards.length === 0) {
      return false;
    }

    const severityRank: Record<string, number> = { critical: 0, important: 1, confirm: 2, info: 3 };
    const sorted = [...relevantHazards].sort((a, b) => {
      const rankDiff = (severityRank[a.severity] ?? 3) - (severityRank[b.severity] ?? 3);
      if (rankDiff !== 0) return rankDiff;
      return a.distanceMeters - b.distanceMeters;
    });

    const top = sorted[0];
    const trackKey = top.trackId || `${top.label}_${top.direction}`;
    const previous = this.announcedTracks.get(trackKey);

    const isCritical = top.severity === 'critical' || top.distanceMeters <= 1.2;
    const priority: SpeechPriority = isCritical
      ? 'critical'
      : top.severity === 'important' || top.isApproaching
      ? 'important'
      : 'ambient';

    const cooldownMs =
      priority === 'critical'
        ? PER_OBJECT_COOLDOWN_MS.critical
        : priority === 'important'
        ? PER_OBJECT_COOLDOWN_MS.important
        : PER_OBJECT_COOLDOWN_MS.ambient;

    let shouldSpeak = false;
    if (!previous) {
      if (isCritical || now - this.lastGlobalWarningTime >= 2500) {
        shouldSpeak = true;
      }
    } else {
      const elapsedMs = now - previous.lastSpokenTime;
      const movedMuchCloser = previous.lastSpokenDistance - top.distanceMeters >= 0.5;
      const escalatedToCritical = isCritical && previous.lastSeverity !== 'critical';

      if (escalatedToCritical && elapsedMs >= 2500) {
        shouldSpeak = true;
      } else if (top.isApproaching && movedMuchCloser && elapsedMs >= 4000) {
        shouldSpeak = true;
      } else if (elapsedMs >= cooldownMs) {
        shouldSpeak = true;
      }
    }

    if (!shouldSpeak) {
      return false;
    }

    const spokenText = this.formatHazardSpeech(top, verbosity);
    const spoke = speechArbiter.speak(spokenText, {
      priority,
      rate: speechRate,
      bypassCooldown: isCritical,
    });

    if (spoke) {
      this.lastGlobalWarningTime = now;
      // Detection-to-speech latency: frame time to speech dispatch.
      this.lastSpeechLatencyMs = Number.isFinite(top.timestamp) ? now - top.timestamp : null;
      const latency = this.lastSpeechLatencyMs;
      if (latency !== null) {
        const level = latency > LATENCY_TARGET_MS ? 'warning' : 'info';
        diagnosticsService.record(
          level,
          'audio',
          `Detection-to-speech latency ${latency} ms for '${top.label}' (${top.severity}); target < ${LATENCY_TARGET_MS} ms`
        );
      }
      this.announcedTracks.set(trackKey, {
        trackKey,
        label: top.label,
        lastDistance: top.distanceMeters,
        lastSpokenTime: now,
        lastSpokenDistance: top.distanceMeters,
        lastSeverity: isCritical ? 'critical' : top.severity,
      });
    }

    return spoke;
  }

  public reset() {
    this.announcedTracks.clear();
    this.currentActiveGoal = null;
    this.lastGlobalWarningTime = 0;
    this.lastSpeechLatencyMs = null;
  }
}

export const contextAwareSpeechManager = new ContextAwareSpeechManager();
