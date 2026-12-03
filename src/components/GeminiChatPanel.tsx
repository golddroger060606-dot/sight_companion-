import React, { useState, useRef, useEffect } from 'react';
import {
  MessageSquare,
  Send,
  Sparkles,
  Bot,
  User,
  Volume2,
  Trash2,
  Lightbulb,
  Loader2,
} from 'lucide-react';
import { ChatMessage } from '../types/sightCompanion';
import { speechArbiter } from '../services/audioService';

interface GeminiChatPanelProps {
  messages: ChatMessage[];
  onSendMessage: (text: string) => void;
  onClearHistory: () => void;
  isProcessing: boolean;
}

export const GeminiChatPanel: React.FC<GeminiChatPanelProps> = ({
  messages,
  onSendMessage,
  onClearHistory,
  isProcessing,
}) => {
  const [inputText, setInputText] = useState('');
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isProcessing]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || isProcessing) return;
    onSendMessage(inputText.trim());
    setInputText('');
  };

  const suggestions = [
    'How do I navigate an unfamiliar subway?',
    'Explain quantum computing simply',
    'Recommend audiobooks for immersion',
    'Help me plan my day',
    'Tell me a joke',
  ];

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center"
            style={{ background: 'rgba(250,204,21,0.1)', border: '1px solid rgba(250,204,21,0.2)' }}
          >
            <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Gemini Assistant
              </h2>
              <span
                className="badge"
                style={{ background: 'rgba(250,204,21,0.08)', color: 'var(--accent)', border: '1px solid rgba(250,204,21,0.15)' }}
              >
                Gemini Flash
              </span>
            </div>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Ask anything or use wake word to command
            </p>
          </div>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center transition-all btn-ghost"
            aria-label="Clear chat history"
            title="Clear history"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Suggestion chips */}
      <div>
        <p className="text-xs font-medium mb-2 flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
          <Lightbulb className="w-3 h-3" />
          Try asking
        </p>
        <div className="flex flex-wrap gap-1.5">
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onSendMessage(s)}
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
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Message Feed */}
      <div
        className="h-96 overflow-y-auto flex flex-col gap-3 p-3 rounded-xl"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
      >
        {messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center p-6">
            <Bot className="w-10 h-10" style={{ color: 'var(--text-muted)' }} />
            <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
              Gemini is ready
            </p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Say the wake word, tap the mic, or type below
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className="max-w-[85%] rounded-xl p-3 space-y-2"
                style={
                  msg.sender === 'user'
                    ? {
                        background: 'var(--accent)',
                        color: '#000',
                      }
                    : {
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border)',
                        color: 'var(--text-primary)',
                      }
                }
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 text-xs font-medium opacity-70">
                    {msg.sender === 'user' ? (
                      <>
                        <User className="w-3 h-3" />
                        You
                      </>
                    ) : (
                      <>
                        <Bot className="w-3 h-3" style={{ color: 'var(--accent)' }} />
                        <span style={{ color: 'var(--accent)' }}>Gemini</span>
                      </>
                    )}
                  </div>

                  {msg.sender === 'gemini' && (
                    <button
                      type="button"
                      onClick={() => speechArbiter.speak(msg.text, { priority: 'important', bypassCooldown: true })}
                      className="p-2 min-w-[44px] min-h-[44px] rounded flex items-center justify-center transition-all opacity-80 hover:opacity-100"
                      aria-label="Read Gemini message aloud"
                      title="Read aloud"
                    >
                      <Volume2 className="w-4 h-4" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                    </button>
                  )}
                </div>

                <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.text}</p>

                {msg.actionTaken && (
                  <p className="text-[10px] font-semibold uppercase opacity-60">
                    Action: {msg.actionTaken}
                  </p>
                )}
              </div>
              <span className="text-[10px] mt-1 px-1" style={{ color: 'var(--text-muted)' }}>
                {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          ))
        )}

        {isProcessing && (
          <div className="flex items-start">
            <div
              className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-medium"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--accent)' }} />
              Gemini is thinking…
            </div>
          </div>
        )}
        <div ref={chatBottomRef} />
      </div>

      {/* Input */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="Ask Gemini anything or type a command…"
          disabled={isProcessing}
          className="input-field flex-1 px-4 py-2.5 text-sm"
          aria-label="Chat input"
        />
        <button
          type="submit"
          disabled={!inputText.trim() || isProcessing}
          className="btn-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-40 flex items-center gap-1.5"
        >
          <Send className="w-4 h-4" />
          Send
        </button>
      </form>
    </div>
  );
};
