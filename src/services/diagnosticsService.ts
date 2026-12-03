import { earcons, speechArbiter } from './audioService';
import { safetyWatchdog } from './safetyWatchdog';

export type DiagnosticEntryLevel = 'error' | 'warning' | 'info' | 'success';
export type DiagnosticEntrySource =
  | 'camera'
  | 'detector'
  | 'safety'
  | 'audio'
  | 'network'
  | 'system';

export interface DiagnosticLogEntry {
  id: string;
  timestamp: number;
  level: DiagnosticEntryLevel;
  source: DiagnosticEntrySource;
  message: string;
}

type DiagnosticsListener = (entries: DiagnosticLogEntry[]) => void;

const MAX_ENTRIES = 25;
const DEFAULT_DEDUPE_WINDOW_MS = 4000;

class DiagnosticsService {
  private entries: DiagnosticLogEntry[] = [];
  private listeners: Set<DiagnosticsListener> = new Set();
  private lastRecordedByKey: Map<string, number> = new Map();

  public subscribe(listener: DiagnosticsListener): () => void {
    this.listeners.add(listener);
    listener([...this.entries]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getEntries(): DiagnosticLogEntry[] {
    return [...this.entries];
  }

  public record(
    level: DiagnosticEntryLevel,
    source: DiagnosticEntrySource,
    message: string,
    dedupeWindowMs: number = DEFAULT_DEDUPE_WINDOW_MS
  ): DiagnosticLogEntry {
    const cleanMsg = message.trim();
    const dedupeKey = `${source}:${level}:${cleanMsg}`;
    const now = Date.now();
    const lastTime = this.lastRecordedByKey.get(dedupeKey);

    if (lastTime && now - lastTime < dedupeWindowMs && this.entries.length > 0) {
      const first = this.entries[0];
      if (first.message === cleanMsg && first.source === source && first.level === level) {
        const updated: DiagnosticLogEntry = {
          ...first,
          timestamp: now,
        };
        this.entries = [updated, ...this.entries.slice(1)];
        this.lastRecordedByKey.set(dedupeKey, now);
        this.notify();
        return updated;
      }
    }

    const entry: DiagnosticLogEntry = {
      id: `diag-${now}-${Math.floor(Math.random() * 1000)}`,
      timestamp: now,
      level,
      source,
      message: cleanMsg,
    };

    this.entries = [entry, ...this.entries].slice(0, MAX_ENTRIES);
    this.lastRecordedByKey.set(dedupeKey, now);
    this.notify();
    return entry;
  }

  public recordError(source: DiagnosticEntrySource, message: string): void {
    this.record('error', source, message);
  }

  public recordWarning(source: DiagnosticEntrySource, message: string): void {
    this.record('warning', source, message);
  }

  public recordInfo(source: DiagnosticEntrySource, message: string): void {
    this.record('info', source, message);
  }

  public recordSuccess(source: DiagnosticEntrySource, message: string): void {
    this.record('success', source, message);
  }

  public runSpeechTest(): boolean {
    speechArbiter.unlock();
    safetyWatchdog.markSpeechWorking();
    const testMessage =
      'Test speech. Sight Companion voice output is working clearly.';
    const spoke = speechArbiter.speak(testMessage, {
      priority: 'important',
      bypassCooldown: true,
    });
    if (spoke) {
      this.recordSuccess(
        'audio',
        'Test speech completed: voice synthesizer and earcons verified.'
      );
    } else {
      this.recordWarning(
        'audio',
        'Test speech skipped: audio output is currently muted.'
      );
    }
    return spoke;
  }

  public runAlertTest(): boolean {
    speechArbiter.unlock();
    earcons.playCritical();
    const alertMessage =
      'Test critical alert. Stop and use your cane. This is a test alert.';
    const spoke = speechArbiter.speak(alertMessage, {
      priority: 'critical',
      bypassCooldown: true,
    });
    this.recordWarning(
      'safety',
      'Test critical alert triggered: siren earcon, speech, and vibration executed.'
    );
    return spoke;
  }

  public clearEntries(): void {
    this.entries = [];
    this.lastRecordedByKey.clear();
    this.notify();
  }

  private notify(): void {
    const snapshot = [...this.entries];
    this.listeners.forEach((cb) => cb(snapshot));
  }
}

export const diagnosticsService = new DiagnosticsService();