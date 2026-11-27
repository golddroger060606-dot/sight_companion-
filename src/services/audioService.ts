/**
 * Earcon synthesizer using Web Audio API
 * Distinct tone signatures:
 * - Critical: sharp short tone (fast, alert, high frequency)
 * - Important: soft double tone (two calm pulses)
 * - Info: gentle rising chime
 * - Confirm: rising crisp confirmation tone
 * - Emergency Siren: alternating dual warning tones
 */

class EarconManager {
  private ctx: AudioContext | null = null;

  private initCtx() {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  playCritical() {
    try {
      this.initCtx();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(440, now + 0.12);

      gain.gain.setValueAtTime(0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + 0.14);

      if ('vibrate' in navigator) {
        navigator.vibrate([120, 40, 120]);
      }
    } catch {}
  }

  playImportant() {
    try {
      this.initCtx();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;

      const osc1 = this.ctx.createOscillator();
      const gain1 = this.ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(587.33, now);
      gain1.gain.setValueAtTime(0.2, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc1.connect(gain1);
      gain1.connect(this.ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.09);

      const osc2 = this.ctx.createOscillator();
      const gain2 = this.ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(659.25, now + 0.12);
      gain2.gain.setValueAtTime(0.2, now + 0.12);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc2.connect(gain2);
      gain2.connect(this.ctx.destination);
      osc2.start(now + 0.12);
      osc2.stop(now + 0.22);

      if ('vibrate' in navigator) {
        navigator.vibrate([80]);
      }
    } catch {}
  }

  playInfo() {
    try {
      this.initCtx();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.16);

      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.18);
    } catch {}
  }

  playConfirm() {
    try {
      this.initCtx();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.15);

      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.18);

      if ('vibrate' in navigator) {
        navigator.vibrate([50, 30, 70]);
      }
    } catch {}
  }

  playEmergency() {
    try {
      this.initCtx();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(900, now);
      osc.frequency.linearRampToValueAtTime(600, now + 0.25);
      osc.frequency.linearRampToValueAtTime(900, now + 0.5);

      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.5);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.5);

      if ('vibrate' in navigator) {
        navigator.vibrate([200, 100, 200]);
      }
    } catch {}
  }
}

export const earcons = new EarconManager();

/**
 * Speech Arbiter & Voice Output Service
 */
class SpeechArbiter {
  private lastSpokenMessages: Map<string, number> = new Map();
  private lastSpokenGlobalText = '';
  private lastSpokenGlobalTime = 0;
  private dedupeCooldownMs = 8000;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private isMuted = false;
  private isCurrentlySpeaking = false;
  private onSpeakingChangeCallbacks: Set<(isSpeaking: boolean, text: string) => void> = new Set();

  public lastSpokenText = '';

  constructor() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = () => {};
    }
  }

  public subscribe(cb: (isSpeaking: boolean, text: string) => void) {
    this.onSpeakingChangeCallbacks.add(cb);
    return () => this.onSpeakingChangeCallbacks.delete(cb);
  }

  private notify(isSpeaking: boolean, text: string) {
    this.isCurrentlySpeaking = isSpeaking;
    this.onSpeakingChangeCallbacks.forEach((cb) => cb(isSpeaking, text));
  }

  public isSpeakingNow(): boolean {
    return this.isCurrentlySpeaking;
  }

  public setMute(muted: boolean) {
    this.isMuted = muted;
    if (muted) {
      this.cancel();
    }
  }

  public cancel() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.currentUtterance = null;
    this.notify(false, '');
  }

  public speak(
    text: string,
    options: {
      priority?: 'critical' | 'important' | 'info' | 'confirm';
      rate?: number;
      bypassCooldown?: boolean;
    } = {}
  ): boolean {
    if (this.isMuted || !text || !text.trim()) return false;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;

    const { priority = 'info', rate = 1.05, bypassCooldown = false } = options;
    const cleanKey = text.trim().toLowerCase();
    const now = Date.now();

    // Deduplication check
    if (!bypassCooldown && priority !== 'critical') {
      const lastTime = this.lastSpokenMessages.get(cleanKey);
      if (lastTime && now - lastTime < this.dedupeCooldownMs) {
        return false;
      }
      if (this.lastSpokenGlobalText === cleanKey && now - this.lastSpokenGlobalTime < 5000) {
        return false;
      }
    }

    this.lastSpokenMessages.set(cleanKey, now);
    this.lastSpokenGlobalText = cleanKey;
    this.lastSpokenGlobalTime = now;

    // Play earcon cue first
    if (priority === 'critical') {
      earcons.playCritical();
      window.speechSynthesis.cancel();
    } else if (priority === 'important') {
      earcons.playImportant();
    } else if (priority === 'confirm') {
      earcons.playConfirm();
    } else {
      earcons.playInfo();
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = priority === 'critical' ? Math.max(rate, 1.2) : rate;
    utterance.pitch = priority === 'critical' ? 1.05 : 1.0;

    const voices = window.speechSynthesis.getVoices();
    const naturalVoice =
      voices.find(
        (v) =>
          v.lang.startsWith('en') &&
          (v.name.includes('Natural') ||
            v.name.includes('Google') ||
            v.name.includes('Samantha') ||
            v.name.includes('Alex'))
      ) || voices.find((v) => v.lang.startsWith('en'));

    if (naturalVoice) {
      utterance.voice = naturalVoice;
    }

    utterance.onstart = () => {
      this.lastSpokenText = text;
      this.notify(true, text);
    };

    utterance.onend = () => {
      if (this.currentUtterance === utterance) {
        this.currentUtterance = null;
        this.notify(false, text);
      }
    };

    utterance.onerror = () => {
      this.currentUtterance = null;
      this.notify(false, text);
    };

    this.currentUtterance = utterance;
    window.speechSynthesis.speak(utterance);
    return true;
  }

  public repeat() {
    if (this.lastSpokenText) {
      this.speak(this.lastSpokenText, { priority: 'info', bypassCooldown: true });
    } else {
      this.speak('No recent announcement to repeat.', { priority: 'info', bypassCooldown: true });
    }
  }
}

export const speechArbiter = new SpeechArbiter();
