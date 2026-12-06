import React from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { FULL_SAFETY_NOTICE, FIRST_RUN_DISCLAIMER_TEXT } from '../services/safetyWatchdog';

export const SettingsScreen: React.FC = () => {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center"
            style={{ background: 'rgba(250,204,21,0.1)', border: '1px solid rgba(250,204,21,0.2)' }}
          >
            <ShieldAlert className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          </div>
          <div>
            <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              Settings
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              App preferences and safety information
            </p>
          </div>
        </div>
      </div>

      {/* Safety notice (full text) */}
      <div
        className="rounded-xl p-4 space-y-4"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
        role="region"
        aria-label="Safety"
      >
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            Safety
          </h3>
        </div>
        <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {FULL_SAFETY_NOTICE}
        </p>
        <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
          A short version of this notice is spoken once on first run:
          &ldquo;{FIRST_RUN_DISCLAIMER_TEXT}&rdquo;
        </p>
      </div>
    </div>
  );
};
