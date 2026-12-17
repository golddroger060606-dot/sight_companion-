/**
 * Honest SOS / emergency helpers.
 *
 * Nothing here claims an action completed unless it has been confirmed.
 * The app cannot silently call or SMS. The phone dialer is opened for the
 * user to press the green call button themselves, and an SMS/share draft is
 * prepared for the user to send. "Sent" is never spoken.
 */

export const DEFAULT_EMERGENCY_NUMBER = '112';

export type EmergencyStatus = 'idle' | 'countdown' | 'dialerOpened' | 'smsPrepared';

export interface EmergencyContact {
  name: string;
  phone: string;
}

export interface EmergencyCoordinates {
  lat: number;
  lng: number;
}

export interface EmergencyState {
  isActive: boolean;
  triggeredAt: number | null;
  cancelCountdown: number;
  reason: string;
  coordinates: EmergencyCoordinates | null;
  status: EmergencyStatus;
}

export const initialEmergencyState = (): EmergencyState => ({
  isActive: false,
  triggeredAt: null,
  cancelCountdown: 5,
  reason: '',
  coordinates: null,
  status: 'idle',
});

export const cancelEmergencyState = (prev: EmergencyState): EmergencyState => ({
  ...prev,
  isActive: false,
  cancelCountdown: 5,
  status: 'idle',
});

export const startEmergencyState = (
  reason: string,
  coordinates: EmergencyCoordinates | null,
): EmergencyState => ({
  isActive: true,
  triggeredAt: Date.now(),
  cancelCountdown: 5,
  reason,
  coordinates,
  status: 'countdown',
});

export const googleMapsLink = (lat: number, lng: number): string =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;

/** Builds the SOS SMS/share message. Never claims the message was sent. */
export const buildSosMessage = (opts: {
  coordinates: EmergencyCoordinates | null;
  contacts: EmergencyContact[];
  userName?: string;
}): string => {
  const { coordinates, contacts, userName } = opts;
  const who = userName ? `${userName} ` : '';
  const parts: string[] = [];
  parts.push(`SOS from ${who}Sight Companion. I need help.`);
  if (coordinates) {
    parts.push(`My location: ${googleMapsLink(coordinates.lat, coordinates.lng)}`);
  } else {
    parts.push('My location is unavailable.');
  }
  if (contacts.length > 0) {
    parts.push('Emergency contacts: ' + contacts.map((c) => `${c.name} (${c.phone})`).join('; '));
  } else {
    parts.push('No emergency contacts saved. Please call the emergency number manually.');
  }
  parts.push('This message was prepared by Sight Companion. It has not been sent — you must send it yourself.');
  return parts.join(' ');
};

/** Forbidden spoken success claims. An honest SOS flow never speaks these. */
const FORBIDDEN_CLAIMS = [
  /alert dispatched/i,
  /sharing live location/i,
  /has been sent/i,
  /was sent/i,
  /successfully sent/i,
  /message sent/i,
  /dispatched to/i,
  /calling for help in 0 seconds/i,
];

/**
 * Returns the honest spoken announcement for an emergency state entry, or null
 * when nothing new needs to be spoken. Never contains a success claim unless a
 * real action has completed and been confirmed (which this app does not do).
 */
export const emergencySpeechFor = (state: EmergencyState, lastStatus?: EmergencyStatus): string | null => {
  if (!state.isActive) return null;
  if (lastStatus === state.status) return null;

  switch (state.status) {
    case 'countdown':
      return `SOS in ${state.cancelCountdown} seconds. Say cancel to stop.`;
    case 'dialerOpened':
      return 'Opening the phone dialer. Press the green call button.';
    case 'smsPrepared':
      return 'Opened the share sheet with your location message. It has not been sent — you must send it yourself.';
    default:
      return null;
  }
};

export const containsForbiddenClaim = (text: string): boolean =>
  FORBIDDEN_CLAIMS.some((re) => re.test(text));
