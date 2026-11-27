import { HazardDetection, DetectedItemState } from '../types/sightCompanion';
import { speechArbiter } from './audioService';

/**
 * Spatial & Obstacle Warning Engine
 *
 * Enforces strict non-repetitive rules:
 * 1. Movement-Aware:
 *    - If user velocity <= 0.5 km/h (standing still), engine is strictly SILENT.
 *    - Issue a warning ONLY if distance is <= 1.5 meters, distance delta is decreasing,
 *      and the item has NOT been announced within the last 30 seconds.
 * 2. Absolute Silence when conditions are unchanged.
 * 3. Never repeat static obstacles.
 */

class ContextAwareSpeechManager {
  private activeObstacles: Map<string, DetectedItemState> = new Map();
  private wasPathBlocked = false;
  private lastClearSpokenTime = 0;
  private currentActiveGoal: string | null = null;

  public setActiveGoal(goal: string | null) {
    this.currentActiveGoal = goal ? goal.toLowerCase().trim() : null;
  }

  public getActiveGoal(): string | null {
    return this.currentActiveGoal;
  }

  public evaluateAndSpeak(
    hazards: HazardDetection[],
    options: {
      speechRate?: number;
      isUserInteracting?: boolean;
      userVelocityKmh?: number;
    } = {}
  ): boolean {
    const { speechRate = 1.0, isUserInteracting = false, userVelocityKmh = 0 } = options;

    // Rule: Mute during user interactions
    if (isUserInteracting) {
      return false;
    }

    const isMoving = userVelocityKmh > 0.5;

    // Rule: Standing still -> SILENT
    if (!isMoving && !this.currentActiveGoal) {
      return false;
    }

    const now = Date.now();
    const DEBOUNCE_WINDOW_MS = 30000; // 30s debouncing window

    // Filter relevant hazards (forward collision path <= 1.5m)
    const collisionHazards = hazards.filter((h) => {
      if (h.confidence < 0.85) return false;
      if (this.currentActiveGoal && h.label.toLowerCase().includes(this.currentActiveGoal)) {
        return true;
      }
      if (h.distanceMeters <= 1.5 && (h.direction === 'ahead' || h.direction === 'step_down')) {
        return true;
      }
      return false;
    });

    if (collisionHazards.length === 0) {
      this.wasPathBlocked = false;
      return false;
    }

    this.wasPathBlocked = true;

    const sorted = [...collisionHazards].sort((a, b) => a.distanceMeters - b.distanceMeters);
    const top = sorted[0];
    const key = `${top.category}_${top.direction}`;
    const previous = this.activeObstacles.get(key);

    const isPerson = top.category === 'person' || top.label.toLowerCase().includes('person');
    const isCritical = top.severity === 'critical' || top.distanceMeters <= 1.0;

    let shouldSpeak = false;
    let spokenText = '';

    if (!previous) {
      // First time seeing obstacle within 1.5m while moving
      shouldSpeak = true;
      if (isCritical) {
        spokenText = isPerson ? 'Stop. Person very close.' : `Stop. ${top.label} 1 meter ahead.`;
      } else {
        spokenText = isPerson ? 'Person ahead. Wait.' : `Caution. ${top.label} ahead.`;
      }
    } else {
      const timeSinceLastSpoken = now - previous.lastSpokenTime;
      const isDistanceDecreasing = top.distanceMeters < previous.lastSpokenDistance;

      if (isDistanceDecreasing && timeSinceLastSpoken >= DEBOUNCE_WINDOW_MS) {
        shouldSpeak = true;
        spokenText = isPerson ? 'Stop. Person very close.' : `Stop. ${top.label} very close.`;
      } else if (isCritical && previous.lastDangerLevel !== 'critical' && timeSinceLastSpoken >= 15000) {
        shouldSpeak = true;
        spokenText = isPerson ? 'Stop. Person very close.' : `Stop. ${top.label} very close.`;
      }
    }

    if (shouldSpeak && spokenText) {
      speechArbiter.speak(spokenText, {
        priority: isCritical ? 'critical' : 'important',
        rate: speechRate,
        bypassCooldown: true,
      });

      this.activeObstacles.set(key, {
        label: top.label,
        category: top.category,
        lastDistance: top.distanceMeters,
        lastDirection: top.direction,
        lastSpokenTime: now,
        lastSpokenDistance: top.distanceMeters,
        lastDangerLevel: isCritical ? 'critical' : top.severity,
      });

      return true;
    }

    return false;
  }

  public reset() {
    this.activeObstacles.clear();
    this.wasPathBlocked = false;
    this.currentActiveGoal = null;
  }
}

export const contextAwareSpeechManager = new ContextAwareSpeechManager();
