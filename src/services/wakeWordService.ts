/**
 * Robust Wake Word & Speech Recognition Controller
 * Handles continuous listening, custom wake words, push-to-talk,
 * debouncing, and feedback-loop suppression.
 */

import { speechArbiter, earcons } from './audioService';

export type WakeWordStatus = 'unsupported' | 'idle' | 'listening_for_wake' | 'active_listening' | 'executing' | 'error';

export interface WakeWordCallbacks {
  onWakeWordTriggered: () => void;
  onCommandCaptured: (command: string) => void;
  onListeningStateChange: (isListening: boolean) => void;
  onError?: (error: string) => void;
}

class WakeWordManager {
  private recognition: any = null;
  private isEnabled: boolean = true;
  private currentWakeWord: string = 'bro';
  private callbacks: WakeWordCallbacks | null = null;
  private isRunning: boolean = false;
  private isManualListening: boolean = false;
  private isAwaitingFollowUp: boolean = false;
  private followUpTimeoutId: any = null;
  private commandDebounceTimer: any = null;
  private restartTimeout: any = null;
  private consecutiveErrorCount: number = 0;

  constructor() {}

  public init(preferredWakeWord: string, callbacks: WakeWordCallbacks) {
    this.currentWakeWord = (preferredWakeWord || 'bro').trim().toLowerCase();
    this.callbacks = callbacks;
  }

  public updateWakeWord(newWakeWord: string) {
    this.currentWakeWord = (newWakeWord || 'bro').trim().toLowerCase();
  }

  public setEnabled(enabled: boolean) {
    this.isEnabled = enabled;
    if (!enabled) {
      this.stop();
    } else {
      this.start();
    }
  }

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    return !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  }

  public start() {
    if (!this.isEnabled || !this.isSupported() || this.isManualListening || this.isRunning) return;

    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {}
      this.recognition = null;
    }

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    try {
      const rec = new SpeechRecognition();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';
      rec.maxAlternatives = 3;

      rec.onstart = () => {
        this.isRunning = true;
        this.consecutiveErrorCount = 0;
      };

      rec.onresult = (event: any) => {
        if (speechArbiter.isSpeakingNow()) {
          return;
        }

        let latestTranscript = '';
        let isFinal = false;

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const item = event.results[i];
          const text = item[0]?.transcript?.trim() || '';
          if (text) {
            latestTranscript = text;
          }
          if (item.isFinal) {
            isFinal = true;
          }
        }

        if (!latestTranscript) return;
        const lowerTranscript = latestTranscript.toLowerCase();

        // 1. If awaiting follow-up command
        if (this.isAwaitingFollowUp) {
          if (this.commandDebounceTimer) clearTimeout(this.commandDebounceTimer);

          if (isFinal || latestTranscript.length > 5) {
            this.finalizeFollowUpCommand(latestTranscript);
          } else {
            this.commandDebounceTimer = setTimeout(() => {
              this.finalizeFollowUpCommand(latestTranscript);
            }, 600);
          }
          return;
        }

        // 2. Wake word match detection
        const escaped = this.currentWakeWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const wakeRegex = new RegExp(`\\b(?:hey\\s+)?(?:${escaped}|bro|assistant|computer)\\b(?:\\s+(.*))?`, 'i');
        const match = lowerTranscript.match(wakeRegex);

        if (match) {
          const commandRemainder = (match[1] || '').trim();

          if (this.callbacks) {
            this.callbacks.onWakeWordTriggered();
          }
          speechArbiter.cancel();
          earcons.playInfo();

          if (commandRemainder && commandRemainder.length > 1) {
            if (isFinal) {
              if (this.callbacks) this.callbacks.onCommandCaptured(commandRemainder);
            } else {
              if (this.commandDebounceTimer) clearTimeout(this.commandDebounceTimer);
              this.commandDebounceTimer = setTimeout(() => {
                if (this.callbacks) this.callbacks.onCommandCaptured(commandRemainder);
              }, 500);
            }
          } else {
            this.startAwaitingFollowUp();
          }
        }
      };

      rec.onerror = (e: any) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        this.consecutiveErrorCount++;
        if (this.callbacks?.onError && this.consecutiveErrorCount > 4) {
          this.callbacks.onError(`Speech recognition notice: ${e.error}`);
        }
      };

      rec.onend = () => {
        this.isRunning = false;
        if (this.isEnabled && !this.isManualListening) {
          if (this.restartTimeout) clearTimeout(this.restartTimeout);
          this.restartTimeout = setTimeout(() => {
            if (this.isEnabled && !this.isManualListening && !this.isRunning) {
              this.start();
            }
          }, 250);
        }
      };

      this.recognition = rec;
      rec.start();
    } catch (err) {
      console.warn('Wake word listener start exception:', err);
      this.isRunning = false;
    }
  }

  private startAwaitingFollowUp() {
    this.isAwaitingFollowUp = true;
    if (this.callbacks) {
      this.callbacks.onListeningStateChange(true);
    }
    if (this.followUpTimeoutId) clearTimeout(this.followUpTimeoutId);
    this.followUpTimeoutId = setTimeout(() => {
      this.cancelAwaitingFollowUp();
    }, 7000);
  }

  private finalizeFollowUpCommand(command: string) {
    this.cancelAwaitingFollowUp();
    const cleanCmd = command.trim();
    if (cleanCmd.length > 1 && this.callbacks) {
      this.callbacks.onCommandCaptured(cleanCmd);
    }
  }

  private cancelAwaitingFollowUp() {
    this.isAwaitingFollowUp = false;
    if (this.followUpTimeoutId) {
      clearTimeout(this.followUpTimeoutId);
      this.followUpTimeoutId = null;
    }
    if (this.commandDebounceTimer) {
      clearTimeout(this.commandDebounceTimer);
      this.commandDebounceTimer = null;
    }
    if (this.callbacks) {
      this.callbacks.onListeningStateChange(false);
    }
  }

  public stop() {
    this.cancelAwaitingFollowUp();
    if (this.restartTimeout) {
      clearTimeout(this.restartTimeout);
      this.restartTimeout = null;
    }
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {}
      this.recognition = null;
    }
    this.isRunning = false;
  }

  public setManualListening(isManual: boolean) {
    this.isManualListening = isManual;
    if (isManual) {
      this.stop();
    } else {
      if (this.isEnabled) {
        setTimeout(() => this.start(), 200);
      }
    }
  }
}

export const wakeWordManager = new WakeWordManager();
