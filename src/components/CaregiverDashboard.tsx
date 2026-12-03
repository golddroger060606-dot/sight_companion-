import React, { useState } from 'react';
import {
  Users,
  MapPin,
  ShieldCheck,
  Activity,
  AlertTriangle,
  History,
  Radio,
  Sliders,
  Save,
  CheckCircle,
} from 'lucide-react';
import { CaregiverLog, UserPreferences } from '../types/sightCompanion';

interface CaregiverDashboardProps {
  logs: CaregiverLog[];
  preferences: UserPreferences;
  onUpdatePreferences: (pref: Partial<UserPreferences>) => void;
  onSavePreferences?: () => void;
  onSendCheckInPing: () => void;
  onOpenDiagnostics?: () => void;
}

export const CaregiverDashboard: React.FC<CaregiverDashboardProps> = ({
  logs,
  preferences,
  onUpdatePreferences,
  onSavePreferences,
  onSendCheckInPing,
  onOpenDiagnostics,
}) => {
  const [saveToast, setSaveToast] = useState(false);

  const handleSave = () => {
    if (onSavePreferences) onSavePreferences();
    setSaveToast(true);
    setTimeout(() => setSaveToast(false), 3000);
  };

  const inputStyle = {
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border)',
    color: 'var(--text-primary)',
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          <div>
            <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              Caregiver Portal
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Remote safety, settings & activity logs
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {saveToast && (
            <span
              className="badge slide-up"
              style={{ background: 'rgba(34,197,94,0.1)', color: '#4ade80', border: '1px solid rgba(34,197,94,0.2)' }}
            >
              <CheckCircle className="w-3 h-3" />
              Saved
            </span>
          )}
          <button
            type="button"
            onClick={handleSave}
            className="btn-primary flex items-center gap-1.5 px-3 py-1.5 text-xs"
          >
            <Save className="w-3.5 h-3.5" />
            Save
          </button>
          <button
            type="button"
            onClick={onSendCheckInPing}
            className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-xs"
          >
            <Radio className="w-3.5 h-3.5 animate-pulse" style={{ color: 'var(--accent)' }} />
            Check-in
          </button>
          {onOpenDiagnostics && (
            <button
              type="button"
              onClick={onOpenDiagnostics}
              className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <Activity className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              Diagnostics
            </button>
          )}
        </div>
      </div>

      {/* Profile Card */}
      <div
        className="rounded-xl p-4 space-y-4"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>User Profile</h3>
          </div>
          <span className="badge" style={{ background: 'rgba(250,204,21,0.08)', color: 'var(--accent)', border: '1px solid rgba(250,204,21,0.15)' }}>
            Active
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {[
            { label: 'Full Name', value: preferences.userName || '', placeholder: 'Alex Morgan', onChange: (v: string) => onUpdatePreferences({ userName: v }) },
            { label: 'Wake Word', value: preferences.preferredWakeWord || 'bro', placeholder: 'bro', onChange: (v: string) => onUpdatePreferences({ preferredWakeWord: v }) },
            { label: 'Emergency Contact', value: preferences.emergencyContact?.name || '', placeholder: 'Sarah Connor', onChange: (v: string) => onUpdatePreferences({ emergencyContact: { ...(preferences.emergencyContact || { phone: '', relationship: 'Caregiver' }), name: v } }) },
            { label: 'Emergency Phone', value: preferences.emergencyContact?.phone || '', placeholder: '+1-555-0192', onChange: (v: string) => onUpdatePreferences({ emergencyContact: { ...(preferences.emergencyContact || { name: '', relationship: 'Caregiver' }), phone: v } }), type: 'tel' },
            { label: 'Voice PIN', value: preferences.voicePin || '1234', placeholder: '1234', onChange: (v: string) => onUpdatePreferences({ voicePin: v }), type: 'password', maxLength: 4 },
          ].map(({ label, value, placeholder, onChange, type, maxLength }: any) => (
            <div key={label}>
              <label htmlFor={`cg-field-${label.toLowerCase().replace(/\s+/g, '-')}`} className="text-[11px] uppercase font-semibold block mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                {label}
              </label>
              <input
                id={`cg-field-${label.toLowerCase().replace(/\s+/g, '-')}`}
                type={type || 'text'}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                maxLength={maxLength}
                className="input-field w-full px-3 py-2 text-xs"
              />
            </div>
          ))}

          <div>
            <label htmlFor="cg-visual-condition" className="text-[11px] uppercase font-semibold block mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Visual Condition
            </label>
            <select
              id="cg-visual-condition"
              value={preferences.visualCondition || 'total_blindness'}
              onChange={(e) => onUpdatePreferences({ visualCondition: e.target.value as any })}
              className="input-field w-full px-3 py-2 text-xs"
            >
              <option value="total_blindness">Total Blindness</option>
              <option value="low_vision">Low Vision</option>
              <option value="tunnel_vision">Tunnel Vision</option>
              <option value="legally_blind">Legally Blind</option>
            </select>
          </div>
        </div>
      </div>

      {/* Preferences */}
      <div
        className="rounded-xl p-4"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label htmlFor="pref-verbosity" className="text-[11px] uppercase font-semibold flex items-center gap-1 mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
              Verbosity
            </label>
            <select
              id="pref-verbosity"
              value={preferences.verbosity}
              onChange={(e) => onUpdatePreferences({ verbosity: e.target.value as UserPreferences['verbosity'] })}
              className="input-field w-full px-3 py-2 text-xs"
            >
              <option value="minimal">Minimal</option>
              <option value="standard">Standard</option>
              <option value="detailed">Detailed</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-speech-rate" className="text-[11px] uppercase font-semibold flex items-center gap-1 mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              Speech Rate: {preferences.speechRate.toFixed(1)}x
            </label>
            <input
              id="pref-speech-rate"
              type="range"
              min="0.7"
              max="1.5"
              step="0.1"
              value={preferences.speechRate}
              onChange={(e) => onUpdatePreferences({ speechRate: parseFloat(e.target.value) })}
              className="w-full min-h-[44px] accent-yellow-400"
            />
          </div>

          <div>
            <label htmlFor="pref-units" className="text-[11px] uppercase font-semibold flex items-center gap-1 mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Units
            </label>
            <select
              id="pref-units"
              value={preferences.units}
              onChange={(e) => onUpdatePreferences({ units: e.target.value as UserPreferences['units'] })}
              className="input-field w-full px-3 py-2 text-xs"
            >
              <option value="meters">Metres</option>
              <option value="steps">Steps</option>
              <option value="feet">Feet</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-theme" className="text-[11px] uppercase font-semibold flex items-center gap-1 mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
              Contrast Theme
            </label>
            <select
              id="pref-theme"
              value={preferences.theme}
              onChange={(e) => onUpdatePreferences({ theme: e.target.value as UserPreferences['theme'] })}
              className="input-field w-full px-3 py-2 text-xs"
            >
              <option value="high-contrast-yellow">High Contrast Yellow</option>
              <option value="high-contrast-white">High Contrast White</option>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </div>
        </div>

        {/* On-Device Privacy Defaults */}
        <div className="pt-3 mt-3 border-t flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--border)' }}>
          <span className="text-[11px] uppercase font-semibold flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            On-Device Privacy (Phone-Only Defaults)
          </span>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={preferences.keepVideoOnDevice ?? true}
                onChange={(e) => onUpdatePreferences({ keepVideoOnDevice: e.target.checked })}
                className="w-4 h-4 accent-yellow-400 cursor-pointer"
                aria-label="Keep video on phone by default"
              />
              <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                Keep Video on Phone
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={preferences.keepAudioOnDevice ?? true}
                onChange={(e) => onUpdatePreferences({ keepAudioOnDevice: e.target.checked })}
                className="w-4 h-4 accent-yellow-400 cursor-pointer"
                aria-label="Keep audio on phone by default"
              />
              <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                Keep Audio on Phone
              </span>
            </label>
          </div>
        </div>
      </div>

      {/* Log Feed */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-medium flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
            <History className="w-3.5 h-3.5" />
            Safety Telemetry
          </h3>
          <span className="text-xs flex items-center gap-1" style={{ color: '#4ade80' }}>
            <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
            GPS Active
          </span>
        </div>

        <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
          {logs.map((log) => (
            <div
              key={log.id}
              className="flex items-start gap-3 p-3 rounded-xl"
              style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
            >
              <div className="shrink-0 mt-0.5">
                {log.severity === 'critical' ? (
                  <AlertTriangle className="w-4 h-4 text-red-400" />
                ) : (
                  <Activity className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{log.title}</span>
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{log.details}</p>
                <div className="flex items-center gap-1 mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  <MapPin className="w-3 h-3" />
                  {log.locationName}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
