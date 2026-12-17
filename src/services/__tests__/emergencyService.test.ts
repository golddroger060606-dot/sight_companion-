import { describe, it, expect } from 'vitest';
import {
  buildSosMessage,
  googleMapsLink,
  emergencySpeechFor,
  containsForbiddenClaim,
  cancelEmergencyState,
  startEmergencyState,
  initialEmergencyState,
  DEFAULT_EMERGENCY_NUMBER,
  type EmergencyState,
} from '../emergencyService';

const coords = { lat: 28.6139, lng: 77.2090 };
const contacts = [
  { name: 'Aunt Meera', phone: '+91-9876543210' },
  { name: 'Neighbor Raj', phone: '+91-9123456789' },
];

describe('buildSosMessage', () => {
  it('includes a Google Maps link when coordinates are available', () => {
    const message = buildSosMessage({ coordinates: coords, contacts, userName: 'Alex' });
    expect(message).toContain(googleMapsLink(coords.lat, coords.lng));
    expect(message).toContain('Aunt Meera');
    expect(message).toContain('+91-9876543210');
  });

  it('says location is unavailable when there are no coordinates', () => {
    const message = buildSosMessage({ coordinates: null, contacts: [], userName: undefined });
    expect(message).toContain('My location is unavailable.');
  });

  it('never claims the message was sent or dispatched', () => {
    const message = buildSosMessage({ coordinates: coords, contacts, userName: 'Alex' });
    expect(containsForbiddenClaim(message)).toBe(false);
    expect(/sent successfully|was sent|alert dispatched|contacts notified/i.test(message)).toBe(false);
    expect(message).toContain('It has not been sent — you must send it yourself.');
  });
});

describe('emergencySpeechFor', () => {
  const base: EmergencyState = {
    isActive: false,
    triggeredAt: null,
    cancelCountdown: 5,
    reason: '',
    coordinates: null,
    status: 'idle',
  };

  it('returns null when the emergency is not active', () => {
    expect(emergencySpeechFor(base)).toBeNull();
  });

  it('speaks an honest cancel countdown, never a success claim', () => {
    const state: EmergencyState = { ...base, isActive: true, status: 'countdown', cancelCountdown: 5 };
    const first = emergencySpeechFor(state);
    expect(first).toContain('5 seconds');
    expect(first).toContain('cancel');
    expect(containsForbiddenClaim(first!)).toBe(false);
    // Same status repeated: nothing new to speak
    expect(emergencySpeechFor(state, state.status)).toBeNull();
  });

  it('speaks the dialer message after the countdown', () => {
    const state: EmergencyState = { ...base, isActive: true, status: 'dialerOpened', cancelCountdown: 0 };
    const text = emergencySpeechFor(state);
    expect(text).toBe('Opening the phone dialer. Press the green call button.');
    expect(containsForbiddenClaim(text!)).toBe(false);
  });

  it('speaks what was opened for the SMS draft, never that it was sent', () => {
    const state: EmergencyState = { ...base, isActive: true, status: 'smsPrepared', cancelCountdown: 0 };
    const text = emergencySpeechFor(state);
    expect(text).toContain('share sheet');
    expect(text).toContain('not been sent');
    expect(text).toContain('you must send it yourself');
    expect(containsForbiddenClaim(text!)).toBe(false);
    expect(/has been sent|was sent|successfully sent|message sent|dispatched to/i.test(text!)).toBe(false);
  });

  it('never speaks a forbidden success claim for any status', () => {
    const statuses: EmergencyState['status'][] = ['countdown', 'dialerOpened', 'smsPrepared'];
    for (const status of statuses) {
      const state: EmergencyState = { ...base, isActive: true, status, cancelCountdown: 0 };
      const text = emergencySpeechFor(state);
      if (text) expect(containsForbiddenClaim(text)).toBe(false);
    }
  });
});

describe('containsForbiddenClaim', () => {
  it('flags removed fake claims', () => {
    expect(containsForbiddenClaim('Emergency alert dispatched to contacts and local emergency services. Sharing live location.')).toBe(true);
    expect(containsForbiddenClaim('Calling for help in 0 seconds.')).toBe(true);
    expect(containsForbiddenClaim('Your message has been sent to all contacts.')).toBe(true);
  });
  it('does not flag honest speech', () => {
    expect(containsForbiddenClaim('SOS in 5 seconds. Say cancel to stop.')).toBe(false);
    expect(containsForbiddenClaim('Emergency call cancelled.')).toBe(false);
  });
});

describe('cancelEmergencyState', () => {
  it('clears the active emergency and resets the countdown', () => {
    const active: EmergencyState = startEmergencyState('Manual SOS', coords);
    expect(active.isActive).toBe(true);
    expect(active.status).toBe('countdown');
    expect(active.cancelCountdown).toBe(5);

    const cancelled = cancelEmergencyState(active);
    expect(cancelled.isActive).toBe(false);
    expect(cancelled.status).toBe('idle');
    expect(cancelled.cancelCountdown).toBe(5);
  });
});

describe('initial state and defaults', () => {
  it('starts idle with the India default emergency number', () => {
    expect(initialEmergencyState().isActive).toBe(false);
    expect(initialEmergencyState().status).toBe('idle');
    expect(DEFAULT_EMERGENCY_NUMBER).toBe('112');
  });
});
