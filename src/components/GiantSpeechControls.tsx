import React, { useState } from 'react';
import { Volume2, RotateCcw, Mic, MicOff, Loader2, Zap, Radio } from 'lucide-react';
import { AssistantVoiceState } from '../types/sightCompanion';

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
  isWakeWordActive = true,
  wakeWordTriggered = false,
  voiceState = 'IDLE_LISTENING',
  onToggleWakeWord,
  onToggleListen,
  onRepeatSpoken,
  onQuickCommand,
  theme,
}) => {
  const [commandInput, setCommandInput] = useState('');
  const isExecuting = voiceState === 'EXECUTING';
  const displayWakeWord = (wakeWord || 'Bro').toLowerCase();

  const quickPhrases = [
    `${wakeWord}, what is ahead?`,
    `${wakeWord}, start camera`,
    `${wakeWord}, find my keys`,
    `${wakeWord}, order lunch`,
    `${wakeWord}, book a ride`,
    `${wakeWord}, where am I?`,
  ];

  return (
    <div className="space-y-4">
      {/* Wake Word Status Bar */}
      <div
        className="flex items-center justify-between px-4 py-3 rounded-xl"
        style={{
          background: wakeWordTriggered
            ? 'rgba(250,204,21,0.15)'
            : isExecuting
            ? 'rgba(168,85,247,0.1)'
            : isWakeWordActive
            ? 'rgba(34,197,94,0.08)'
            : 'var(--bg-elevated)',
          border: `1px solid ${
            wakeWordTriggered
              ? 'rgba(250,204,21,0.4)'
              : isExecuting
              ? 'rgba(168,85,247,0.3)'
              : isWakeWordActive
              ? 'rgba(34,197,94,0.2)'
              : 'var(--border)'
          }`,
        }}
      >
        <div className="flex items-center gap-2.5">
          <span
            className="w-2 h-2 rounded-full"
            style={{
              background: wakeWordTriggered
                ? '#facc15'
                : isExecuting
                ? '#a855f7'
                : isWakeWordActive
                ? '#4ade80'
                : 'var(--text-muted)',
              boxShadow: isWakeWordActive && !isExecuting
                ? '0 0 6px rgba(74,222,128,0.6)'
                : 'none',
            }}
          />
          <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            {wakeWordTriggered
              ? `Wake word "${displayWakeWord}" detected — listening`
              : isExecuting
              ? 'Processing command…'
              : isWakeWordActive
              ? `Say "${displayWakeWord}" anytime to start`
              : 'Wake word inactive'}
          </span>
        </div>

        {onToggleWakeWord && (
          <button
            type="button"
            onClick={onToggleWakeWord}
            className="text-xs font-semibold px-3 py-1 rounded-lg transition-all"
            style={{
              background: isWakeWordActive ? 'rgba(34,197,94,0.1)' : 'var(--bg-card)',
              color: isWakeWordActive ? '#4ade80' : 'var(--text-muted)',
              border: `1px solid ${isWakeWordActive ? 'rgba(34,197,94,0.25)' : 'var(--border)'}`,
            }}
          >
            {isWakeWordActive ? 'ON' : 'OFF'}
          </button>
        )}
      </div>

      {/* Last Spoken Output Card */}
      <div
        className="rounded-xl p-4"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
        role="region"
        aria-label="Last Spoken Message"
        aria-live="polite"
      >
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Volume2
              className="w-4 h-4"
              style={{ color: isSpeaking ? 'var(--accent)' : 'var(--text-muted)' }}
            />
            <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              {isSpeaking ? 'Assistant speaking…' : 'Last response'}
            </span>
            {userName && (
              <span
                className="text-xs px-2 py-0.5 rounded-full"
                style={{ background: 'rgba(250,204,21,0.08)', color: 'var(--accent)', border: '1px solid rgba(250,204,21,0.15)' }}
              >
                {userName}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onRepeatSpoken}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-all btn-ghost"
            aria-label="Repeat last message"
          >
            <RotateCcw className="w-3 h-3" />
            Repeat
          </button>
        </div>
        <p
          className="text-base font-medium leading-relaxed"
          style={{ color: lastSpokenText ? 'var(--text-primary)' : 'var(--text-muted)' }}
        >
          {lastSpokenText || `Say "${wakeWord}" or tap the mic to begin…`}
        </p>
      </div>

      {/* Main Mic Button */}
      <button
        type="button"
        onClick={onToggleListen}
        className="w-full py-5 rounded-xl font-semibold text-lg flex items-center justify-center gap-3 transition-all focus:outline-none"
        style={{
          background: isExecuting
            ? 'var(--bg-elevated)'
            : isListening
            ? 'rgba(239,68,68,0.15)'
            : 'var(--accent)',
          border: `2px solid ${
            isExecuting
              ? 'var(--border-accent)'
              : isListening
              ? 'rgba(239,68,68,0.4)'
              : 'transparent'
          }`,
          color: isExecuting ? 'var(--text-secondary)' : isListening ? '#f87171' : '#000',
          boxShadow: !isExecuting && !isListening ? '0 0 24px rgba(250,204,21,0.2)' : 'none',
        }}
        aria-label={isListening ? 'Stop listening' : 'Start voice assistant'}
      >
        {isExecuting ? (
          <>
            <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--accent)' }} />
            <span style={{ color: 'var(--accent)' }}>Processing…</span>
          </>
        ) : isListening ? (
          <>
            <MicOff className="w-6 h-6 animate-pulse" />
            Listening — tap to stop
          </>
        ) : (
          <>
            <Mic className="w-6 h-6" />
            Tap to Speak
          </>
        )}
      </button>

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
        <input
          value={commandInput}
          onChange={(e) => setCommandInput(e.target.value)}
          type="text"
          placeholder={`Type a command or ask "${wakeWord}, order lunch"…`}
          className="input-field flex-1 px-4 py-2.5 text-sm"
          aria-label="Text command input"
        />
        <button
          type="submit"
          disabled={!commandInput.trim()}
          className="btn-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-40 flex items-center gap-1.5"
        >
          <Zap className="w-4 h-4" />
          Send
        </button>
      </form>

      {/* Quick Command Chips */}
      <div>
        <p className="text-xs font-medium mb-2 flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
          <Radio className="w-3 h-3" />
          Quick commands
        </p>
        <div className="flex flex-wrap gap-1.5">
          {quickPhrases.map((phrase) => (
            <button
              key={phrase}
              type="button"
              onClick={() => onQuickCommand(phrase)}
              className="px-3 py-1 rounded-lg text-xs font-medium transition-all"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                color: 'var(--text-secondary)',
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLButtonElement).style.color = 'var(--text-primary)';
                (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--border-accent)';
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLButtonElement).style.color = 'var(--text-secondary)';
                (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--border)';
              }}
            >
              {phrase}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
