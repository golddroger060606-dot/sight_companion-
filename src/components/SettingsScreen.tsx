import React, { useState } from 'react';
import { ShieldAlert, ShieldCheck, PhoneCall, UserPlus, MinusCircle, PlusCircle, AlertTriangle, Lock } from 'lucide-react';
import { FULL_SAFETY_NOTICE, FIRST_RUN_DISCLAIMER_TEXT } from '../services/safetyWatchdog';
import type { UserPreferences, EmergencyContact } from '../types/sightCompanion';
import { DEFAULT_EMERGENCY_NUMBER } from '../services/emergencyService';

interface SettingsScreenProps {
  preferences: UserPreferences;
  onUpdatePreferences: (next: Partial<UserPreferences>) => void;
}

const isValidPhone = (value: string): boolean =>
  /^\+?[0-9\s\-()]{7,}$/.test(value.trim());

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  preferences,
  onUpdatePreferences,
}) => {
  const [contacts, setContacts] = useState<EmergencyContact[]>(preferences.emergencyContacts);
  const [emergencyNumber, setEmergencyNumber] = useState(preferences.emergencyNumber || DEFAULT_EMERGENCY_NUMBER);
  const [consent, setConsent] = useState(preferences.emergencyConsent);
  const [newContact, setNewContact] = useState({ name: '', phone: '' });

  const addContact = () => {
    const name = newContact.name.trim();
    const phone = newContact.phone.trim();
    if (!name || !phone) return;
    if (!isValidPhone(phone)) return;
    if (contacts.some((c) => c.phone === phone)) return;
    setContacts([...contacts, { name, phone }]);
    setNewContact({ name: '', phone: '' });
  };

  const removeContact = (index: number) => {
    setContacts(contacts.filter((_, i) => i !== index));
  };

  const persist = () => {
    onUpdatePreferences({
      emergencyContacts: contacts,
      emergencyNumber: emergencyNumber.trim() || DEFAULT_EMERGENCY_NUMBER,
      emergencyConsent: consent,
    });
  };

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

      {/* Emergency contacts — stored on the device only, with explicit consent */}
      <div
        className="rounded-xl p-4 space-y-4"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
        role="region"
        aria-label="Emergency contacts"
      >
        <div className="flex items-center gap-2">
          <PhoneCall className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            Emergency contacts (SOS)
          </h3>
        </div>
        <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          Contacts and your country emergency number are stored on this device only. Sight Companion
          cannot place a silent call or send a silent SMS. When you trigger SOS, the phone dialer
          opens and you must press the green call button yourself, then an SMS draft with your
          location is prepared for you to send — it is never sent automatically.
        </p>

        <label
          className="flex items-center gap-2 cursor-pointer"
          style={{ color: 'var(--text-secondary)', fontSize: '13px' }}
        >
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => {
              setConsent(e.target.checked);
              persist();
            }}
            className="w-4 h-4 rounded accent-red-500"
          />
          I consent to storing my emergency contacts on this device
        </label>

        {!consent && (
          <p className="text-[12px] text-zinc-400">
            Enable consent to save emergency contacts. SOS still works without contacts using the
            emergency number below.
          </p>
        )}

        <div className="flex gap-2 items-end">
          <input
            type="text"
            placeholder="Contact name"
            value={newContact.name}
            onChange={(e) => setNewContact({ ...newContact, name: e.target.value })}
            className="flex-1 px-2 py-1.5 rounded border"
            style={{ background: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)', fontSize: '13px' }}
          />
          <input
            type="tel"
            placeholder="Phone number"
            value={newContact.phone}
            onChange={(e) => setNewContact({ ...newContact, phone: e.target.value })}
            className="flex-1 px-2 py-1.5 rounded border"
            style={{ background: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)', fontSize: '13px' }}
          />
          <button
            type="button"
            onClick={addContact}
            disabled={!isValidPhone(newContact.phone.trim()) || !newContact.name.trim()}
            className="px-3 py-1.5 rounded-xl font-semibold text-xs"
            style={{
              background: 'var(--accent)',
              border: '1px solid transparent',
              color: '#000',
              opacity: (!isValidPhone(newContact.phone.trim()) || !newContact.name.trim()) ? 0.5 : 1,
            }}
          >
            <PlusCircle className="w-3 h-3" /> Add
          </button>
        </div>

        <ul className="space-y-1">
          {contacts.length === 0 && (
            <li className="text-[12px] text-zinc-400">No emergency contacts saved.</li>
          )}
          {contacts.map((contact, index) => (
            <li key={index} className="flex items-center justify-between gap-2 px-2 py-1.5 rounded border" style={{ background: 'var(--bg-base)', borderColor: 'var(--border)' }}>
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{contact.name}</span>
                <span className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>{contact.phone}</span>
              </div>
              <button
                type="button"
                onClick={() => { removeContact(index); persist(); }}
                className="p-1 rounded hover:bg-red-500/20"
                aria-label={`Remove ${contact.name}`}
              >
                <MinusCircle className="w-3 h-3" style={{ color: 'var(--text-muted)' }} />
              </button>
            </li>
          ))}
        </ul>

        <div className="flex gap-2 items-end">
          <input
            type="tel"
            placeholder="Country emergency number (default 112)"
            value={emergencyNumber}
            onChange={(e) => setEmergencyNumber(e.target.value)}
            className="flex-1 px-2 py-1.5 rounded border"
            style={{ background: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)', fontSize: '13px' }}
          />
          <button
            type="button"
            onClick={persist}
            disabled={!consent}
            className="px-3 py-1.5 rounded-xl font-semibold text-xs transition-all"
            style={{
              background: consent ? 'var(--accent)' : 'var(--bg-elevated)',
              border: `1px solid ${consent ? 'transparent' : 'var(--border)'}`,
              color: consent ? '#000' : 'var(--text-secondary)',
              opacity: consent ? 1 : 0.5,
            }}
          >
            Save
          </button>
        </div>
      </div>

      {/* Experimental free-space / unknown-obstacle alerts */}
      <div
        className="rounded-xl p-4 space-y-4"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
        role="region"
        aria-label="Experimental free-space alerts"
      >
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" style={{ color: '#fbbf24' }} />
          <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            Free-space obstacle alerts <span style={{ color: '#fbbf24' }}>(experimental)</span>
          </h3>
        </div>
        <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          When enabled, Sight Companion warns &ldquo;Something ahead, about X metres&rdquo; if anything
          is close in the central corridor &mdash; even when the object class is unknown. This uses a
          lightweight monocular free-space estimate from detection boxes, not a depth sensor, so it
          cannot prove the path is clear and never will. Ultrasonic central-beam distance is preferred
          when fresh. Off by default; keep your cane or guide dog as your primary protection.
        </p>
        <label
          className="flex items-center gap-2 cursor-pointer"
          style={{ color: 'var(--text-secondary)', fontSize: '13px' }}
        >
          <input
            type="checkbox"
            checked={Boolean(preferences.freeSpaceAlertsEnabled)}
            onChange={(e) => {
              onUpdatePreferences({ freeSpaceAlertsEnabled: e.target.checked });
            }}
            className="w-4 h-4 rounded accent-yellow-400"
          />
          Enable free-space obstacle alerts (experimental, off by default)
        </label>
      </div>

      {/* Privacy & On-Device Processing */}
      <div
        className="rounded-xl p-4 space-y-3"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
        role="region"
        aria-label="Privacy and on-device processing"
      >
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-green-400" aria-hidden="true" />
          <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            Privacy &amp; On-Device Processing
          </h3>
        </div>
        <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          Video frames and speech audio stay on your phone by default. Real-time YOLOv8n obstacle
          detection and speech alerts run locally with zero cloud dependency.
        </p>
        <label
          className="flex items-center gap-2 cursor-pointer"
          style={{ color: 'var(--text-secondary)', fontSize: '13px' }}
        >
          <input
            type="checkbox"
            checked={preferences.keepVideoOnDevice ?? true}
            onChange={(e) => onUpdatePreferences({ keepVideoOnDevice: e.target.checked })}
            className="w-4 h-4 rounded accent-yellow-400"
          />
          Keep video on phone by default (local YOLOv8n only)
        </label>
        <label
          className="flex items-center gap-2 cursor-pointer"
          style={{ color: 'var(--text-secondary)', fontSize: '13px' }}
        >
          <input
            type="checkbox"
            checked={preferences.keepAudioOnDevice ?? true}
            onChange={(e) => onUpdatePreferences({ keepAudioOnDevice: e.target.checked })}
            className="w-4 h-4 rounded accent-yellow-400"
          />
          Keep audio on phone by default (on-device speech synthesis)
        </label>
      </div>
    </div>
  );
};
