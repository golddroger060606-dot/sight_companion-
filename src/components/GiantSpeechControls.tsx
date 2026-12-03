import React, { useState } from 'react';
import { Volume2, RotateCcw, Mic, MicOff, Loader2, Zap, Radio } from 'lucide-react';
import type { AssistantVoiceState } from '../types/sightCompanion';

interface GiantSpeechControlsProps {
  isListening: boolean;
  isSpeaking: boolean;
  lastSpokenText: string;
  userName?: string;
  wakeWord?: string;
  isWakeWordActive?: boolean;
  wakeWordTriggered?: boolean;
  voiceState?: AssistantVoiceState;
  onToggleWakeWord?: () => void;
  onToggleListen: () => void;
  onRepeatSpoken: () => void;
  onQuickCommand: (cmd: string) => void;
  theme: 'high-contrast-yellow' | 'high-contrast-white' | 'dark' | 'light';
}

export const GiantSpeechControls: React.FC<GiantSpeechControlsProps> = ({
  isListening,
  isSpeaking,
  lastSpokenText,
  userName,
  wakeWord = 'Bro',
  isWakeWordActive = false,
  wakeWordTriggered = false,
  voiceState = 'IDLE_LISTENING',
  onToggleWakeWord,
  onToggleListen,
  onRepeatSpoken,
  onQuickCommand,
}) => {
  const [commandInput, setCommandInput] = useState('');
  const isExecuting = voiceState === 'EXECUTING';
  const displayWakeWord = (wakeWord || 'Bro').toLowerCase();

  const quickPhrases = [
    'start',
    'stop',
    'what is around me',
    'repeat',
    'status',
    'louder',
    'slower',
  ];

  return (
    <section aria-label="Voice Assistant Controls" className="space-y-4">
      {/* Primary Push-to-Talk Button (Volume key or tap) */}
      <button
        type="button"
        onClick={onToggleListen}
        className="w-full min-h-[64px] py-5 px-4 rounded-xl font-bold text-lg flex flex-col items-center justify-center gap-1 transition-all"
        style={{
          background: isExecuting
            ? 'var(--bg-elevated)'
            : isListening
            ? 'rgba(239,68,68,0.22)'
            : 'var(--accent)',
          border: `2px solid ${
            isExecuting
              ? 'var(--border-accent)'
              : isListening
              ? '#ef4444'
              : 'transparent'
          }`,
          color: isExecuting ? 'var(--text-primary)' : isListening ? '#fca5a5' : '#000000',
        }}
        aria-pressed={isListening}
        aria-label={
          isListening
            ? 'Stop listening for voice command'
            : 'Push to talk. Tap or press a hardware volume key to speak a command.'
        }
      >
        <span className="flex items-center gap-3">
          {isExecuting ? (
            <>
              <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <span>Processing command…</span>
            </>
          ) : isListening ? (
            <>
              <MicOff className="w-6 h-6 animate-pulse" aria-hidden="true" />
              <span>Listening — tap to stop</span>
            </>
          ) : (
            <>
              <Mic className="w-6 h-6" aria-hidden="true" />
              <span>Push to Talk</span>
            </>
          )}
        </span>
        {!isExecuting && !isListening && (
          <span className="text-xs font-semibold opacity-80">
            Primary: tap here or press Volume Up / Down key
          </span>
        )}
      </button>

      {/* Last Spoken Output Card */}
      <div
        className="rounded-xl p-4"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
        role="region"
        aria-label="Last Spoken Announcement"
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Volume2
              className="w-4 h-4"
              style={{ color: isSpeaking ? 'var(--accent)' : 'var(--text-secondary)' }}
              aria-hidden="true"
            />
            <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              {isSpeaking ? 'Assistant speaking…' : 'Last announcement'}
            </span>
            {userName && (
              <span
                className="text-xs px-2 py-0.5 rounded-full font-semibold"
                style={{
                  background: 'rgba(250,204,21,0.12)',
                  color: 'var(--accent)',
                  border: '1px solid var(--border)',
                }}
              >
                {userName}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onRepeatSpoken}
            className="flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg text-xs font-semibold btn-ghost"
            aria-label="Repeat last spoken announcement"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Repeat
          </button>
        </div>
        <p
          className="text-base font-medium leading-relaxed"
          style={{ color: lastSpokenText ? 'var(--text-primary)' : 'var(--text-secondary)' }}
        >
          {lastSpokenText || 'Tap anywhere or press a volume key to hear welcome and run startup self-test.'}
        </p>
      </div>

      {/* Optional Wake Word Status Bar */}
      <div
        className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl"
        style={{
          background: wakeWordTriggered
            ? 'rgba(250,204,21,0.16)'
            : isWakeWordActive
            ? 'rgba(34,197,94,0.1)'
            : 'var(--bg-elevated)',
          border: `1px solid ${
            wakeWordTriggered
              ? 'var(--border-accent)'
              : isWakeWordActive
              ? 'rgba(34,197,94,0.35)'
              : 'var(--border)'
          }`,
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{
              background: wakeWordTriggered
                ? 'var(--accent)'
                : isWakeWordActive
                ? '#4ade80'
                : 'var(--text-muted)',
            }}
            aria-hidden="true"
          />
          <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            {wakeWordTriggered
              ? `Wake word "${displayWakeWord}" detected — listening`
              : isWakeWordActive
              ? `Optional wake word ON: say "${displayWakeWord}"`
              : `Optional wake word OFF (Push-to-Talk active)`}
          </span>
        </div>

        {onToggleWakeWord && (
          <button
            type="button"
            onClick={onToggleWakeWord}
            aria-pressed={isWakeWordActive}
            aria-label={isWakeWordActive ? 'Disable optional wake word listening' : 'Enable optional wake word listening'}
            className="text-xs font-bold px-3.5 min-h-[44px] rounded-lg transition-all shrink-0"
            style={{
              background: isWakeWordActive ? 'rgba(34,197,94,0.16)' : 'var(--bg-card)',
              color: isWakeWordActive ? '#4ade80' : 'var(--text-primary)',
              border: `1px solid ${isWakeWordActive ? 'rgba(34,197,94,0.4)' : 'var(--border)'}`,
            }}
          >
            Wake Word: {isWakeWordActive ? 'ON' : 'OFF'}
          </button>
        )}
      </div>

      {/* Text Command Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (commandInput.trim()) {
            onQuickCommand(commandInput.trim());
            setCommandInput('');
          }
        }}
        className="flex items-center gap-2"
      >
        <label htmlFor="voice-command-text-input" className="sr-only">
          Type a voice command
        </label>
        <input
          id="voice-command-text-input"
          value={commandInput}
          onChange={(e) => setCommandInput(e.target.value)}
          type="text"
          placeholder='Type a command: "what is around me", "status", "louder"…'
          className="input-field flex-1 px-4 py-2.5 text-sm"
        />
        <button
          type="submit"
          disabled={!commandInput.trim()}
          className="btn-primary px-4 py-2.5 min-h-[44px] text-sm font-semibold disabled:opacity-40 flex items-center gap-1.5"
          aria-label="Send typed command"
        >
          <Zap className="w-4 h-4" aria-hidden="true" />
          Send
        </button>
      </form>

      {/* Primary Quick Command Chips */}
      <div>
        <p className="text-xs font-semibold mb-2 flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
          <Radio className="w-3.5 h-3.5" aria-hidden="true" />
          Voice &amp; tap commands
        </p>
        <div className="flex flex-wrap gap-2">
          {quickPhrases.map((phrase) => (
            <button
              key={phrase}
              type="button"
              onClick={() => onQuickCommand(phrase)}
              className="px-3.5 py-2 min-h-[44px] rounded-lg text-xs font-semibold transition-all btn-ghost capitalize"
              aria-label={`Run command: ${phrase}`}
            >
              {phrase}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
};
