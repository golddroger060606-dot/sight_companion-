import type { UltrasonicReading } from '../types/sightCompanion';

export type UltrasonicListener = (reading: UltrasonicReading | null) => void;

/**
 * Adapter contract for a hardware ultrasonic rangefinder arriving from
 * the camera module (e.g. BLE GATT, WebSerial, or WebSocket bridge).
 */
export interface UltrasonicSensorAdapter {
  readonly id: string;
  start(): Promise<void> | void;
  stop(): Promise<void> | void;
}

const DEFAULT_MAX_READING_AGE_MS = 1000;

class UltrasonicSensorBridge {
  private latestReading: UltrasonicReading | null = null;
  private listeners: Set<UltrasonicListener> = new Set();
  private activeAdapter: UltrasonicSensorAdapter | null = null;

  /**
   * Ingest a normalized ultrasonic sensor reading from the camera module.
   */
  public ingestReading(reading: UltrasonicReading): void {
    if (!Number.isFinite(reading.distanceMeters) || reading.distanceMeters <= 0) {
      return;
    }
    const normalized: UltrasonicReading = {
      distanceMeters: Number(reading.distanceMeters.toFixed(2)),
      timestamp: reading.timestamp || Date.now(),
      sensorId: reading.sensorId || 'camera-module-ultrasonic',
      beamAngleDeg: reading.beamAngleDeg ?? 15,
      confidence: reading.confidence ?? 0.95,
      valid: reading.valid ?? true,
    };
    this.latestReading = normalized;
    this.notify();
  }

  /**
   * Parse common text or JSON telemetry frames from an external camera module.
   * Supports e.g. `US:1.42`, `{"distanceMeters": 1.42}`, or `{"distance_cm": 142}`.
   */
  public parseRawPacket(raw: string): UltrasonicReading | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;

    if (trimmed.startsWith('US:')) {
      const meters = parseFloat(trimmed.slice(3));
      if (Number.isFinite(meters) && meters > 0) {
        const reading: UltrasonicReading = {
          distanceMeters: meters,
          timestamp: Date.now(),
          valid: true,
        };
        this.ingestReading(reading);
        return reading;
      }
      return null;
    }

    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      let meters: number | null = null;
      if (typeof parsed.distanceMeters === 'number') {
        meters = parsed.distanceMeters;
      } else if (typeof parsed.distance_m === 'number') {
        meters = parsed.distance_m;
      } else if (typeof parsed.distance_cm === 'number') {
        meters = parsed.distance_cm / 100;
      } else if (typeof parsed.distance_mm === 'number') {
        meters = parsed.distance_mm / 1000;
      }

      if (meters !== null && Number.isFinite(meters) && meters > 0) {
        const reading: UltrasonicReading = {
          distanceMeters: meters,
          timestamp: typeof parsed.timestamp === 'number' ? parsed.timestamp : Date.now(),
          sensorId: typeof parsed.sensorId === 'string' ? parsed.sensorId : undefined,
          beamAngleDeg: typeof parsed.beamAngleDeg === 'number' ? parsed.beamAngleDeg : undefined,
          confidence: typeof parsed.confidence === 'number' ? parsed.confidence : undefined,
          valid: typeof parsed.valid === 'boolean' ? parsed.valid : true,
        };
        this.ingestReading(reading);
        return reading;
      }
    } catch {
      // Ignore malformed telemetry packets
    }

    return null;
  }

  /**
   * Returns the latest valid ultrasonic reading if it is newer than maxAgeMs.
   */
  public getFreshReading(maxAgeMs: number = DEFAULT_MAX_READING_AGE_MS): UltrasonicReading | null {
    if (!this.latestReading || this.latestReading.valid === false) {
      return null;
    }
    if (Date.now() - this.latestReading.timestamp > maxAgeMs) {
      return null;
    }
    return this.latestReading;
  }

  public getLastReading(): UltrasonicReading | null {
    return this.latestReading;
  }

  public clearReading(): void {
    this.latestReading = null;
    this.notify();
  }

  public async attachAdapter(adapter: UltrasonicSensorAdapter): Promise<void> {
    if (this.activeAdapter) {
      await this.activeAdapter.stop();
    }
    this.activeAdapter = adapter;
    await adapter.start();
  }

  public async detachAdapter(): Promise<void> {
    if (this.activeAdapter) {
      await this.activeAdapter.stop();
      this.activeAdapter = null;
    }
    this.clearReading();
  }

  public subscribe(listener: UltrasonicListener): () => void {
    this.listeners.add(listener);
    listener(this.getFreshReading());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const fresh = this.getFreshReading();
    this.listeners.forEach((cb) => cb(fresh));
  }
}

export const ultrasonicSensorBridge = new UltrasonicSensorBridge();
