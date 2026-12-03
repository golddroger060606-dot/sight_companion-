/**
 * Google Maps Routes API (New) & Geocoding Service
 *
 * Modern Google Routes API REST endpoint:
 * https://routes.googleapis.com/directions/v2:computeRoutes
 */

export const getGoogleMapsApiKey = (): string => {
  if (typeof process !== 'undefined' && process.env && process.env.VITE_GOOGLE_MAPS_API_KEY) {
    return process.env.VITE_GOOGLE_MAPS_API_KEY;
  }
  if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_GOOGLE_MAPS_API_KEY) {
    return import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  }
  return '';
};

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
}

/**
 * Decodes Google encoded polyline string into array of lat/lng coordinates
 */
export function decodePolyline(encoded: string): { lat: number; lng: number }[] {
  const points: { lat: number; lng: number }[] = [];
  let index = 0;
  const len = encoded.length;
  let lat = 0;
  let lng = 0;

  while (index < len) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dlng;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }

  return points;
}

/**
 * Calculate Great-Circle Distance between two coordinates in meters (Haversine formula)
 */
export function calculateHaversineDistance(
  coord1: { lat: number; lng: number },
  coord2: { lat: number; lng: number }
): number {
  const R = 6371e3; // Earth radius in meters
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

/**
 * Reverse Geocode coordinates into a human-readable location description
 */
export async function reverseGeocodeLocation(lat: number, lng: number): Promise<string | null> {
  const apiKey = getGoogleMapsApiKey();
  if (apiKey) {
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${apiKey}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data.status === 'OK' && data.results && data.results.length > 0) {
          return data.results[0].formatted_address;
        }
      }
    } catch (err) {
      console.warn('Google Geocode API fetch failed:', err);
    }
  }

  try {
    const osmRes = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`
    );
    if (osmRes.ok) {
      const osmData = await osmRes.json();
      if (osmData && osmData.display_name) {
        return osmData.display_name;
      }
    }
  } catch (e) {
    console.warn('Fallback reverse geocode error:', e);
  }

  return null;
}

/**
 * Geocode text search into exact destination coordinates with location biasing
 */
export async function geocodeDestination(
  query: string,
  userLocation?: { lat: number; lng: number }
): Promise<{ lat: number; lng: number; formattedAddress: string } | null> {
  const apiKey = getGoogleMapsApiKey();
  const trimmed = query.trim();

  // 1. Google Geocoding API with location biasing
  if (apiKey) {
    try {
      let url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(trimmed)}&key=${apiKey}`;
      if (userLocation) {
        const delta = 0.08;
        url += `&bounds=${userLocation.lat - delta},${userLocation.lng - delta}|${userLocation.lat + delta},${userLocation.lng + delta}`;
      }

      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data.status === 'OK' && data.results && data.results.length > 0) {
          const top = data.results[0];
          return {
            lat: top.geometry.location.lat,
            lng: top.geometry.location.lng,
            formattedAddress: top.formatted_address,
          };
        }
      }
    } catch (err) {
      console.warn('Google Geocode destination error:', err);
    }
  }

  // 2. OpenStreetMap Nominatim fallback with location biasing
  try {
    let osmUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(trimmed)}&limit=1`;
    if (userLocation) {
      const delta = 0.08;
      osmUrl += `&viewbox=${userLocation.lng - delta},${userLocation.lat + delta},${userLocation.lng + delta},${userLocation.lat - delta}&bounded=0`;
    }

    const osmRes = await fetch(osmUrl);
    if (osmRes.ok) {
      const osmData = await osmRes.json();
      if (osmData && osmData.length > 0) {
        return {
          lat: parseFloat(osmData[0].lat),
          lng: parseFloat(osmData[0].lon),
          formattedAddress: osmData[0].display_name,
        };
      }
    }
  } catch (e) {
    console.warn('Fallback search error:', e);
  }

  // 3. Fallback coordinate generation relative to user location if offline
  if (userLocation) {
    return {
      lat: userLocation.lat + 0.002,
      lng: userLocation.lng + 0.0015,
      formattedAddress: trimmed,
    };
  }

  return null;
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

/**
 * Calculate pedestrian walking route between origin and destination
 */
export async function fetchPedestrianRoute(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number }
): Promise<NavigationRouteResult | null> {
  const apiKey = getGoogleMapsApiKey();

  // 1. Google Routes API (New)
  if (apiKey) {
    try {
      const routesEndpoint = 'https://routes.googleapis.com/directions/v2:computeRoutes';
      const requestBody = {
        origin: {
          location: {
            latLng: {
              latitude: origin.lat,
              longitude: origin.lng,
            },
          },
        },
        destination: {
          location: {
            latLng: {
              latitude: destination.lat,
              longitude: destination.lng,
            },
          },
        },
        travelMode: 'WALK',
        computeAlternativeRoutes: false,
        polylineQuality: 'HIGH_QUALITY',
        polylineEncoding: 'ENCODED_POLYLINE',
        units: 'METRIC',
      };

      const response = await fetch(routesEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration,routes.legs.steps.navigationInstruction,routes.legs.steps.startLocation,routes.legs.steps.endLocation',
        },
        body: JSON.stringify(requestBody),
      });

      if (response.ok) {
        const data = await response.json();
        if (data && data.routes && data.routes.length > 0) {
          const route = data.routes[0];
          const leg = route.legs?.[0];
          const encoded = route.polyline?.encodedPolyline;
          const polyCoords = encoded ? decodePolyline(encoded) : [origin, destination];

          const steps: RouteStep[] = (leg?.steps || []).map((st: any) => {
            const rawText = st.navigationInstruction?.instructions || '';
            const cleanText = cleanManeuverInstruction(rawText);
            const maneuver = st.navigationInstruction?.maneuver;
            const instruction = cleanText || humanizeManeuver(maneuver, 'Continue straight');

            return {
              instruction,
              distanceMeters: Number(st.distanceMeters || 0),
              durationSeconds: parseInt(st.staticDuration?.replace('s', '') || '0', 10),
              startLocation: {
                lat: st.startLocation?.latLng?.latitude ?? origin.lat,
                lng: st.startLocation?.latLng?.longitude ?? origin.lng,
              },
              endLocation: {
                lat: st.endLocation?.latLng?.latitude ?? destination.lat,
                lng: st.endLocation?.latLng?.longitude ?? destination.lng,
              },
              maneuver,
            };
          });

          if (steps.length === 0 || !steps[steps.length - 1].instruction.toLowerCase().includes('arrived')) {
            steps.push({
              instruction: 'You have arrived at your destination.',
              distanceMeters: 0,
              durationSeconds: 0,
              startLocation: destination,
              endLocation: destination,
            });
          }

          return {
            summary: 'Google Routes (Pedestrian)',
            totalDistanceMeters: Number(route.distanceMeters || 0),
            totalDurationSeconds: parseInt(route.duration?.replace('s', '') || '0', 10),
            overviewPolylineCoords: polyCoords,
            steps,
          };
        }
      }
    } catch (routesApiErr) {
      console.warn('Google Routes API fetch attempt failed:', routesApiErr);
    }
  }

  // 2. OpenStreetMap OSRM Foot Routing fallback
  try {
    const osrmUrl = `https://router.project-osrm.org/route/v1/foot/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=full&geometries=geojson&steps=true`;
    const res = await fetch(osrmUrl);
    if (res.ok) {
      const data = await res.json();
      if (data.code === 'Ok' && data.routes && data.routes.length > 0) {
        const r = data.routes[0];
        const leg = r.legs[0];

        const steps: RouteStep[] = leg.steps.map((s: any) => {
          let text = s.name ? `Proceed onto ${s.name}` : 'Continue straight';
          if (s.maneuver) {
            const m = s.maneuver;
            const type = m.type || '';
            const modifier = m.modifier || '';
            if (type === 'depart') text = `Head ${modifier || 'forward'} on ${s.name || 'path'}`;
            else if (type === 'turn') text = `Turn ${modifier || 'safely'} onto ${s.name || 'path'}`;
            else if (type === 'arrive') text = 'You have arrived at your destination';
            else if (modifier) text = `Turn ${modifier} onto ${s.name || 'path'}`;
          }

          return {
            instruction: text,
            distanceMeters: Math.round(s.distance || 0),
            durationSeconds: Math.round(s.duration || 0),
            startLocation: { lat: s.maneuver.location[1], lng: s.maneuver.location[0] },
            endLocation: { lat: s.maneuver.location[1], lng: s.maneuver.location[0] },
            maneuver: s.maneuver?.modifier || s.maneuver?.type,
          };
        });

        const polyCoords = (r.geometry?.coordinates || []).map((coord: number[]) => ({
          lat: coord[1],
          lng: coord[0],
        }));

        return {
          summary: 'Pedestrian Pathway',
          totalDistanceMeters: Math.round(r.distance),
          totalDurationSeconds: Math.round(r.duration),
          overviewPolylineCoords: polyCoords,
          steps,
        };
      }
    }
  } catch (osrmErr) {
    console.warn('Foot router fallback failed:', osrmErr);
  }

  // 3. Fallback direct pedestrian route segment
  const dist = calculateHaversineDistance(origin, destination);
  return {
    summary: 'Direct Walking Path',
    totalDistanceMeters: dist,
    totalDurationSeconds: Math.round(dist / 1.2),
    overviewPolylineCoords: [origin, destination],
    steps: [
      {
        instruction: 'Head forward toward destination.',
        distanceMeters: dist,
        durationSeconds: Math.round(dist / 1.2),
        startLocation: origin,
        endLocation: destination,
      },
      {
        instruction: 'You have arrived at your destination.',
        distanceMeters: 0,
        durationSeconds: 0,
        startLocation: destination,
        endLocation: destination,
      },
    ],
  };
}
