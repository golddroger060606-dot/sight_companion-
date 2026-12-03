/**
 * Earcon synthesizer using Web Audio API
 * Distinct tone signatures:
 * - Critical: sharp short tone (fast, alert, high frequency)
 * - Important: soft double tone (two calm pulses)
 * - Info / Ambient: gentle rising chime
 * - Confirm: rising crisp confirmation tone
 * - Emergency Siren: alternating dual warning tones
 */

class EarconManager {
  private ctx: AudioContext | null = null;

  public unlock() {
    this.initCtx();
  }

  private initCtx() {
    if (typeof window === 'undefined') return;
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

export type SpeechPriority = 'critical' | 'important' | 'ambient' | 'info' | 'confirm';

interface QueuedSpeechItem {
  text: string;
  priority: 'critical' | 'important' | 'ambient';
  earconKind: SpeechPriority;
  rate: number;
}

type SpeechListener = (
  isSpeaking: boolean,
  text: string,
  priority?: 'critical' | 'important' | 'ambient'
) => void;

/**
 * Priority Speech Queue & Voice Output Service
 *
 * - critical: immediately interrupts active speech and clears lower-priority queued items
 * - important (and confirm): waits in bounded queue if currently speaking
 * - ambient (and non-bypass info): dropped immediately if speech engine is busy
 */
class SpeechArbiter {
  private lastSpokenMessages: Map<string, number> = new Map();
  private lastSpokenGlobalText = '';
  private lastSpokenGlobalTime = 0;
  private dedupeCooldownMs = 8000;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private queue: QueuedSpeechItem[] = [];
  private readonly maxQueueSize = 4;

  private isMuted = false;
  private isCurrentlySpeaking = false;
  private volume = 0.95;
  private defaultRate = 1.0;
  private onSpeakingChangeCallbacks: Set<SpeechListener> = new Set();

  public lastSpokenText = '';

  constructor() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = () => {};
    }
  }

  public unlock() {
    earcons.unlock();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices();
      } catch {}
    }
  }

  public isSpeechSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  public subscribe(cb: SpeechListener) {
    this.onSpeakingChangeCallbacks.add(cb);
    return () => {
      this.onSpeakingChangeCallbacks.delete(cb);
    };
  }

  private notify(
    isSpeaking: boolean,
    text: string,
    priority?: 'critical' | 'important' | 'ambient'
  ) {
    this.isCurrentlySpeaking = isSpeaking;
    this.onSpeakingChangeCallbacks.forEach((cb) => cb(isSpeaking, text, priority));
  }

  public isSpeakingNow(): boolean {
    return this.isCurrentlySpeaking;
  }

  public getQueueLength(): number {
    return this.queue.length;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(vol: number): number {
    this.volume = Math.max(0.2, Math.min(1.0, Number(vol.toFixed(2))));
    return this.volume;
  }

  public louder(): number {
    const next = this.setVolume(this.volume + 0.15);
    this.speak(`Volume at ${Math.round(next * 100)} percent.`, {
      priority: 'important',
      bypassCooldown: true,
    });
    return next;
  }

  public getRate(): number {
    return this.defaultRate;
  }

  public setRate(rate: number): number {
    this.defaultRate = Math.max(0.65, Math.min(1.6, Number(rate.toFixed(2))));
    return this.defaultRate;
  }

  public setMute(muted: boolean) {
    this.isMuted = muted;
    if (muted) {
      this.cancel();
    }
  }

  public cancel() {
    this.queue = [];
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.currentUtterance = null;
    this.notify(false, '');
  }

  private normalizePriority(
    priority: SpeechPriority,
    bypassCooldown: boolean
  ): 'critical' | 'important' | 'ambient' {
    if (priority === 'critical') return 'critical';
    if (priority === 'important' || priority === 'confirm') return 'important';
    if (priority === 'info' && bypassCooldown) return 'important';
    return 'ambient';
  }

  public speak(
    text: string,
    options: {
      priority?: SpeechPriority;
      rate?: number;
      bypassCooldown?: boolean;
    } = {}
  ): boolean {
    if (this.isMuted || !text || !text.trim()) return false;

    const { priority = 'info', rate = this.defaultRate, bypassCooldown = false } = options;
    const normalizedPriority = this.normalizePriority(priority, bypassCooldown);
    const cleanKey = text.trim().toLowerCase();
    const now = Date.now();

    // Ambient speech is dropped immediately when busy
    if (normalizedPriority === 'ambient' && (this.isCurrentlySpeaking || this.queue.length > 0)) {
      return false;
    }

    // Deduplication check
    if (!bypassCooldown && normalizedPriority !== 'critical') {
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

    const item: QueuedSpeechItem = {
      text: text.trim(),
      priority: normalizedPriority,
      earconKind: priority,
      rate,
    };

    if (normalizedPriority === 'critical') {
      // Critical interrupts current utterance and clears lower-priority queued items
      this.queue = this.queue.filter((q) => q.priority === 'critical');
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      this.currentUtterance = null;
      this.dispatchUtterance(item);
      return true;
    }

    // If idle, speak immediately; if busy, queue important items (bounded)
    if (!this.isCurrentlySpeaking) {
      this.dispatchUtterance(item);
      return true;
    }

    if (this.queue.some((q) => q.text.toLowerCase() === cleanKey)) {
      return false;
    }
    if (this.queue.length >= this.maxQueueSize) {
      this.queue.shift();
    }
    this.queue.push(item);
    return true;
  }

  private dispatchUtterance(item: QueuedSpeechItem) {
    // Update lastSpokenText & notify listeners even if speechSynthesis is absent (mirrors to aria-live)
    this.lastSpokenText = item.text;

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.notify(false, item.text, item.priority);
      return;
    }

    if (item.earconKind === 'critical') {
      earcons.playCritical();
    } else if (item.earconKind === 'important') {
      earcons.playImportant();
    } else if (item.earconKind === 'confirm') {
      earcons.playConfirm();
    } else {
      earcons.playInfo();
    }

    const utterance = new SpeechSynthesisUtterance(item.text);
    utterance.volume = this.volume;
    utterance.rate = item.priority === 'critical' ? Math.max(item.rate, 1.15) : item.rate;
    utterance.pitch = item.priority === 'critical' ? 1.05 : 1.0;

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

    this.isCurrentlySpeaking = true;
    this.notify(true, item.text, item.priority);

    utterance.onstart = () => {
      this.lastSpokenText = item.text;
      this.notify(true, item.text, item.priority);
    };

    const finish = () => {
      if (this.currentUtterance === utterance) {
        this.currentUtterance = null;
        this.notify(false, item.text, item.priority);
        const next = this.queue.shift();
        if (next) {
          this.dispatchUtterance(next);
        }
      }
    };

    utterance.onend = finish;
    utterance.onerror = finish;

    this.currentUtterance = utterance;
    window.speechSynthesis.speak(utterance);
  }

  public repeat() {
    if (this.lastSpokenText) {
      this.speak(this.lastSpokenText, { priority: 'important', bypassCooldown: true });
    } else {
      this.speak('No recent announcement to repeat.', { priority: 'important', bypassCooldown: true });
    }
  }
}

export const speechArbiter = new SpeechArbiter();
