/**
 * Walking navigation + geocoding backed by server-side API functions.
 *
 * The client NEVER holds a Google Maps provider key for geocoding or routing.
 * All keyed calls go to /api/geocode and /api/route, which read
 * GOOGLE_MAPS_API_KEY from the server environment. Falls back to no-key
 * providers (Nominatim, OSRM demo) when no server key is configured.
 *
 * Pure helpers (polyline decode, haversine, maneuver text) remain here.
 */

export interface RouteStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  startLocation: { lat: number; lng: number };
  endLocation: { lat: number; lng: number };
  maneuver?: string;
}

export interface NavigationRouteResult {
  summary: string;
  totalDistanceMeters: number;
  totalDurationSeconds: number;
  overviewPolylineCoords: { lat: number; lng: number }[];
  steps: RouteStep[];
  originAddress?: string;
  destinationAddress?: string;
  provider?: string;
  demoWarning?: string;
}

export interface GeocodeResult {
  lat: number;
  lng: number;
  formattedAddress: string;
  provider: string;
}

/**
 * Optional map-tile key only. Geocoding and routing must NOT use this from the
 * client — they go through /api/geocode and /api/route. Restrict this key by
 * HTTP referrer (web) and/or Android package + SHA-1 in Google Cloud Console.
 */
export const getGoogleMapsApiKey = (): string => {
  if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_GOOGLE_MAPS_API_KEY) {
    return import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  }
  return '';
};

async function postJson(path: string, body: unknown): Promise<any> {
  const resp = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  return resp.json().catch(() => ({}));
}

/**
 * Reverse geocode coordinates into a human-readable address via /api/geocode.
 */
export async function reverseGeocodeLocation(lat: number, lng: number): Promise<string | null> {
  try {
    const data = await postJson('/api/geocode', { lat, lng });
    if (data?.ok && data.formattedAddress) {
      return data.formattedAddress;
    }
  } catch (err) {
    console.warn('Reverse geocode request failed:', err);
  }
  return null;
}

/**
 * Geocode text search into destination coordinates via /api/geocode.
 */
export async function geocodeDestination(
  query: string,
  userLocation?: { lat: number; lng: number }
): Promise<GeocodeResult | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;
  try {
    const data = await postJson('/api/geocode', { query: trimmed, userLocation });
    if (data?.ok && typeof data.lat === 'number' && typeof data.lng === 'number') {
      return {
        lat: data.lat,
        lng: data.lng,
        formattedAddress: data.formattedAddress || trimmed,
        provider: data.provider || 'unknown',
      };
    }
  } catch (err) {
    console.warn('Geocode destination request failed:', err);
  }
  return null;
}

/**
 * Calculate pedestrian walking route via /api/route.
 */
export async function fetchPedestrianRoute(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number }
): Promise<NavigationRouteResult | null> {
  try {
    const data = await postJson('/api/route', { origin, destination });
    if (data?.ok) {
      return {
        summary: data.summary || 'Walking route',
        totalDistanceMeters: Number(data.totalDistanceMeters || 0),
        totalDurationSeconds: Number(data.totalDurationSeconds || 0),
        overviewPolylineCoords: Array.isArray(data.overviewPolylineCoords)
          ? data.overviewPolylineCoords.map((p: any) => ({ lat: Number(p.lat), lng: Number(p.lng) }))
          : [origin, destination],
        steps: Array.isArray(data.steps)
          ? data.steps.map((s: any) => ({
              instruction: s.instruction || 'Continue straight',
              distanceMeters: Number(s.distanceMeters || 0),
              durationSeconds: Number(s.durationSeconds || 0),
              startLocation: {
                lat: s.startLocation?.lat ?? origin.lat,
                lng: s.startLocation?.lng ?? origin.lng,
              },
              endLocation: {
                lat: s.endLocation?.lat ?? destination.lat,
                lng: s.endLocation?.lng ?? destination.lng,
              },
              maneuver: s.maneuver,
            }))
          : [],
        provider: data.provider,
        demoWarning: data.demoWarning,
      };
    }
  } catch (err) {
    console.warn('Route request failed:', err);
  }
  return null;
}

/**
 * Calculate Great-Circle Distance between two coordinates in meters (Haversine formula)
 */
export function calculateHaversineDistance(
  coord1: { lat: number; lng: number },
  coord2: { lat: number; lng: number }
): number {
  const R = 6371e3;
  const phi1 = (coord1.lat * Math.PI) / 180;
  const phi2 = (coord2.lat * Math.PI) / 180;
  const deltaPhi = ((coord2.lat - coord1.lat) * Math.PI) / 180;
  const deltaLambda = ((coord2.lng - coord1.lng) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.round(R * c);
}

export function cleanManeuverInstruction(htmlInstruction: string): string {
  if (!htmlInstruction) return '';
  return htmlInstruction
    .replace(/<div[^>]*>/gi, '. ')
    .replace(/<\/div>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function humanizeManeuver(maneuver: string | undefined, defaultText: string): string {
  if (!maneuver) return defaultText || 'Continue straight';
  const m = maneuver.toLowerCase();
  if (m.includes('turn_left') || m === 'turn-left' || m === 'left') return 'Turn left';
  if (m.includes('turn_right') || m === 'turn-right' || m === 'right') return 'Turn right';
  if (m.includes('turn_slight_left') || m === 'slight-left') return 'Turn slight left';
  if (m.includes('turn_slight_right') || m === 'slight-right') return 'Turn slight right';
  if (m.includes('turn_sharp_left') || m === 'sharp-left') return 'Turn sharp left';
  if (m.includes('turn_sharp_right') || m === 'sharp-right') return 'Turn sharp right';
  if (m.includes('uturn')) return 'Make a U-turn when safe';
  if (m.includes('depart')) return 'Head forward on the pedestrian pathway';
  if (m.includes('arrive') || m.includes('destination')) return 'You have arrived at your destination';
  return defaultText || 'Continue straight';
}
