import React, { useEffect } from 'react';
import { ShieldAlert, PhoneCall, MapPin, XCircle, Siren } from 'lucide-react';
import { EmergencyState } from '../types/sightCompanion';
import { earcons, speechArbiter } from '../services/audioService';

interface EmergencyModalProps {
  emergencyState: EmergencyState;
  onCancelEmergency: () => void;
  onTriggerNow: () => void;
}

export const EmergencyModal: React.FC<EmergencyModalProps> = ({
  emergencyState,
  onCancelEmergency,
  onTriggerNow,
}) => {
  if (!emergencyState.isActive) return null;

  useEffect(() => {
    if (emergencyState.cancelCountdown > 0) {
      earcons.playEmergency();
      speechArbiter.speak(
        `Calling for help in ${emergencyState.cancelCountdown} seconds. Say cancel to stop.`,
        { priority: 'critical', bypassCooldown: true }
      );
    } else if (emergencyState.cancelCountdown === 0) {
      speechArbiter.speak(
        'Emergency alert dispatched to contacts and local emergency services. Sharing live location.',
        { priority: 'critical', bypassCooldown: true }
      );
    }
  }, [emergencyState.cancelCountdown]);

  const isCountingDown = emergencyState.cancelCountdown > 0;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="emergency-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.92)', backdropFilter: 'blur(20px)' }}
    >
      <div
        className="w-full max-w-md rounded-2xl p-6 flex flex-col items-center text-center"
        style={{
          background: '#1a0707',
          border: '1px solid rgba(239,68,68,0.4)',
          boxShadow: '0 0 60px rgba(239,68,68,0.2)',
        }}
      >
        {/* Icon */}
        <div
          className="w-16 h-16 rounded-2xl flex items-center justify-center mb-5"
          style={{ background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.3)' }}
        >
          <Siren className="w-8 h-8 text-red-400 animate-pulse" />
        </div>

        <h2
          id="emergency-title"
          className="text-2xl font-bold tracking-tight mb-1"
          style={{ color: '#fafafa' }}
        >
          {isCountingDown ? 'Emergency Triggered' : 'SOS Dispatched'}
        </h2>

        <p className="text-sm mb-5" style={{ color: '#a1a1aa' }}>
          {emergencyState.reason || 'Manual SOS trigger'}
        </p>

        {/* Countdown or dispatched info */}
        {isCountingDown ? (
          <div
            className="w-full rounded-xl p-5 mb-5 text-center"
            style={{ background: 'rgba(0,0,0,0.5)', border: '1px solid rgba(250,204,21,0.3)' }}
          >
            <span
              className="text-7xl font-black font-mono block mb-2"
              style={{ color: 'var(--accent)' }}
            >
              {emergencyState.cancelCountdown}
            </span>
            <p className="text-sm font-medium" style={{ color: '#a1a1aa' }}>
              Say "Cancel" or tap below to abort
            </p>
          </div>
        ) : (
          <div
            className="w-full rounded-xl p-4 mb-5 space-y-2.5 text-left"
            style={{ background: 'rgba(0,0,0,0.5)', border: '1px solid rgba(34,197,94,0.2)' }}
          >
            <div className="flex items-center gap-2 text-sm font-medium" style={{ color: '#4ade80' }}>
              <PhoneCall className="w-4 h-4" />
              Notifying contacts
            </div>
            <ul className="space-y-1 pl-6">
              {emergencyState.contactsNotified.map((c) => (
                <li key={c} className="text-sm" style={{ color: '#a1a1aa' }}>
                  {c}
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-2 text-xs" style={{ color: '#facc15' }}>
              <MapPin className="w-3.5 h-3.5" />
              {emergencyState.coordinates
                ? `${emergencyState.coordinates.lat.toFixed(4)}, ${emergencyState.coordinates.lng.toFixed(4)}`
                : '37.7749° N, 122.4194° W'}
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="w-full flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={onCancelEmergency}
            className="flex-1 py-3.5 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-all"
            style={{
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-accent)',
              color: 'var(--text-primary)',
            }}
          >
            <XCircle className="w-4 h-4" />
            Cancel SOS
          </button>

          {isCountingDown && (
            <button
              type="button"
              onClick={onTriggerNow}
              className="flex-1 py-3.5 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-all"
              style={{
                background: '#dc2626',
                border: '1px solid rgba(239,68,68,0.4)',
                color: '#fff',
              }}
            >
              <ShieldAlert className="w-4 h-4" />
              Dispatch Now
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
