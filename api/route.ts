/**
 * Vercel serverless function: server-side walking route.
 *
 * The Google Maps API key lives ONLY in the server environment
 * (GOOGLE_MAPS_API_KEY, no VITE_ prefix). The client never holds a provider
 * key for routing. Falls back to the public OSRM foot router (clearly labeled
 * as a demo) when no Google key is configured, so route calculation still
 * returns a shape in degraded mode. Do NOT rely on the OSRM demo in
 * production — record your chosen routing provider in docs/decisions.md.
 *
 * Rate limited per client IP (+ endpoint).
 */

import { rateLimit } from './utils/rateLimit';

const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY;

export default async function handler(req: any, res: any) {
  const { allowed, remaining, resetAt, limit } = rateLimit(req, 'route');
  res.setHeader('X-RateLimit-Limit', String(limit));
  res.setHeader('X-RateLimit-Remaining', String(remaining));
  res.setHeader('X-RateLimit-Reset', String(resetAt));
  if (!allowed) {
    res.status(429).json({
      ok: false,
      rateLimited: true,
      spokenBrief: 'Too many route requests. Please wait a moment and try again.',
    });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, spokenBrief: 'Method not allowed.' });
    return;
  }

  const { origin, destination } = req.body || {};
  const oLat = origin?.lat != null ? Number(origin.lat) : NaN;
  const oLng = origin?.lng != null ? Number(origin.lng) : NaN;
  const dLat = destination?.lat != null ? Number(destination.lat) : NaN;
  const dLng = destination?.lng != null ? Number(destination.lng) : NaN;
  if (!Number.isFinite(oLat) || !Number.isFinite(oLng) || !Number.isFinite(dLat) || !Number.isFinite(dLng)) {
    res.status(400).json({ ok: false, spokenBrief: 'Origin and destination coordinates are required.' });
    return;
  }

  // 1. Google Routes API (New) — pedestrian (production, keyed)
  if (GOOGLE_MAPS_API_KEY) {
    try {
      const routesEndpoint = 'https://routes.googleapis.com/directions/v2:computeRoutes';
      const requestBody = {
        origin: { location: { latLng: { latitude: oLat, longitude: oLng } } },
        destination: { location: { latLng: { latitude: dLat, longitude: dLng } } },
        travelMode: 'WALK',
        computeAlternativeRoutes: false,
        polylineQuality: 'HIGH_QUALITY',
        polylineEncoding: 'ENCODED_POLYLINE',
        units: 'METRIC',
      };
      const resp = await fetch(routesEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY,
          'X-Goog-FieldMask':
            'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration,routes.legs.steps.navigationInstruction,routes.legs.steps.startLocation,routes.legs.steps.endLocation',
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(15000),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.routes && data.routes.length > 0) {
          const route = data.routes[0];
          const leg = route.legs?.[0];
          const encoded = route.polyline?.encodedPolyline;
          const polyCoords = encoded ? decodePolyline(encoded) : [{ lat: oLat, lng: oLng }, { lat: dLat, lng: dLng }];
          const steps = (leg?.steps || []).map((st: any) => {
            const rawText = st.navigationInstruction?.instructions || '';
            const cleanText = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            const maneuver = st.navigationInstruction?.maneuver;
            return {
              instruction: cleanText || humanizeManeuver(maneuver, 'Continue straight'),
              distanceMeters: Number(st.distanceMeters || 0),
              durationSeconds: parseInt(st.staticDuration?.replace('s', '') || '0', 10),
              startLocation: {
                lat: st.startLocation?.latLng?.latitude ?? oLat,
                lng: st.startLocation?.latLng?.longitude ?? oLng,
              },
              endLocation: {
                lat: st.endLocation?.latLng?.latitude ?? dLat,
                lng: st.endLocation?.latLng?.longitude ?? dLng,
              },
              maneuver,
            };
          });
          if (steps.length === 0 || !steps[steps.length - 1].instruction.toLowerCase().includes('arrived')) {
            steps.push({ instruction: 'You have arrived at your destination.', distanceMeters: 0, durationSeconds: 0, startLocation: { lat: dLat, lng: dLng }, endLocation: { lat: dLat, lng: dLng } });
          }
          return res.status(200).json({
            ok: true,
            provider: 'google-routes',
            summary: 'Google Routes (Pedestrian)',
            totalDistanceMeters: Number(route.distanceMeters || 0),
            totalDurationSeconds: parseInt(route.duration?.replace('s', '') || '0', 10),
            overviewPolylineCoords: polyCoords,
            steps,
          });
        }
      }
    } catch (err) {
      console.warn('Google Routes server error:', err);
    }
  }

  // 2. OSRM foot router fallback (public demo — NOT for production reliance)
  try {
    const osrmUrl = `https://router.project-osrm.org/route/v1/foot/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson&steps=true`;
    const resp = await fetch(osrmUrl, { signal: AbortSignal.timeout(15000) });
    if (resp.ok) {
      const data = await resp.json();
      if (data.code === 'Ok' && data.routes && data.routes.length > 0) {
        const r = data.routes[0];
        const leg = r.legs[0];
        const steps = leg.steps.map((s: any) => {
          let text = s.name ? `Proceed onto ${s.name}` : 'Continue straight';
          if (s.maneuver) {
            const type = s.maneuver.type || '';
            const modifier = s.maneuver.modifier || '';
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
        const polyCoords = (r.geometry?.coordinates || []).map((coord: number[]) => ({ lat: coord[1], lng: coord[0] }));
        return res.status(200).json({
          ok: true,
          provider: 'osrm-foot-demo',
          summary: 'Pedestrian Pathway (demo router)',
          totalDistanceMeters: Math.round(r.distance),
          totalDurationSeconds: Math.round(r.duration),
          overviewPolylineCoords: polyCoords,
          steps,
          demoWarning: 'OSRM public demo server — not guaranteed for production. Set GOOGLE_MAPS_API_KEY for production routing.',
        });
      }
    }
  } catch (err) {
    console.warn('OSRM fallback error:', err);
  }

  return res.status(200).json({
    ok: false,
    offlineOrUnavailable: true,
    spokenBrief: 'Could not calculate a walking route. Routing provider is not configured.',
  });
}

function decodePolyline(encoded: string): { lat: number; lng: number }[] {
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
