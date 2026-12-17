import React, { useEffect, useRef } from 'react';
import { ShieldAlert, PhoneCall, MapPin, XCircle, Siren, Share2 } from 'lucide-react';
import type { EmergencyState } from '../types/sightCompanion';
import { earcons, speechArbiter } from '../services/audioService';
import { emergencySpeechFor } from '../services/emergencyService';

interface EmergencyModalProps {
  emergencyState: EmergencyState;
  onCancelEmergency: () => void;
}

export const EmergencyModal: React.FC<EmergencyModalProps> = ({
  emergencyState,
  onCancelEmergency,
}) => {
  if (!emergencyState.isActive) return null;

  const isCountingDown = emergencyState.status === 'countdown';
  const lastStatusRef = useRef<EmergencyState['status'] | undefined>(undefined);

  useEffect(() => {
    const announcement = emergencySpeechFor(emergencyState, lastStatusRef.current);
    lastStatusRef.current = emergencyState.status;

    if (announcement) {
      if (emergencyState.status === 'countdown') {
        earcons.playEmergency();
      }
      speechArbiter.speak(announcement, { priority: 'critical', bypassCooldown: true });
    }
  }, [emergencyState.status, emergencyState.cancelCountdown, emergencyState.isActive]);

  const hasLocation = emergencyState.coordinates !== null;
  const locationText = hasLocation
    ? `Location: ${emergencyState.coordinates!.lat.toFixed(5)}, ${emergencyState.coordinates!.lng.toFixed(5)} (device GPS)`
    : 'Location unavailable — GPS permission not granted.';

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
          {isCountingDown ? 'SOS — Countdown' : 'SOS Active'}
        </h2>

        <p className="text-sm mb-5" style={{ color: '#a1a1aa' }}>
          {emergencyState.reason || 'Manual SOS trigger'}
        </p>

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
            className="w-full rounded-xl p-5 mb-5 space-y-3 text-left"
            style={{ background: 'rgba(0,0,0,0.5)', border: '1px solid rgba(239,68,68,0.3)' }}
          >
            {emergencyState.status === 'dialerOpened' && (
              <>
                <div className="flex items-center gap-2 text-sm font-medium" style={{ color: '#facc15' }}>
                  <PhoneCall className="w-4 h-4" />
                  Phone dialer opened
                </div>
                <p className="text-sm" style={{ color: '#a1a1aa' }}>
                  Press the green call button to call the emergency number.
                </p>
              </>
            )}
            {emergencyState.status === 'smsPrepared' && (
              <>
                <div className="flex items-center gap-2 text-sm font-medium" style={{ color: '#facc15' }}>
                  <Share2 className="w-4 h-4" />
                  Location message prepared
                </div>
                <p className="text-sm" style={{ color: '#a1a1aa' }}>
                  An SMS/share draft with your location link is ready. It has{' '}
                  <span style={{ color: '#f87171', fontWeight: 600 }}>not</span> been sent — you must send it yourself.
                </p>
              </>
            )}
            <div className="flex items-center gap-2 text-xs" style={{ color: '#a1a1aa' }}>
              <MapPin className="w-3.5 h-3.5" />
              <span>{locationText}</span>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onCancelEmergency}
          className="w-full py-3.5 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-all"
          style={{
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-accent)',
            color: 'var(--text-primary)',
          }}
        >
          <XCircle className="w-4 h-4" />
          Cancel SOS
        </button>
      </div>
    </div>
  );
};
