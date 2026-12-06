/**
 * Vercel serverless function: server-side geocoding / place search.
 *
 * The Google Maps API key lives ONLY in the server environment
 * (GOOGLE_MAPS_API_KEY, no VITE_ prefix). The client never holds a provider
 * key for geocoding. Falls back to OpenStreetMap Nominatim (no key) when no
 * Google key is configured, so place search still works in degraded mode.
 *
 * Rate limited per client IP (+ endpoint).
 */

import { rateLimit } from './utils/rateLimit';

const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY;

export default async function handler(req: any, res: any) {
  const { allowed, remaining, resetAt, limit } = rateLimit(req, 'geocode');
  res.setHeader('X-RateLimit-Limit', String(limit));
  res.setHeader('X-RateLimit-Remaining', String(remaining));
  res.setHeader('X-RateLimit-Reset', String(resetAt));
  if (!allowed) {
    res.status(429).json({
      ok: false,
      rateLimited: true,
      spokenBrief: 'Too many place-search requests. Please wait a moment and try again.',
    });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, spokenBrief: 'Method not allowed.' });
    return;
  }

  const { query, userLocation, lat, lng } = req.body || {};
  const q = String(query || '').trim();
  const reverseLat = lat != null ? Number(lat) : NaN;
  const reverseLng = lng != null ? Number(lng) : NaN;
  const isReverse = !q && Number.isFinite(reverseLat) && Number.isFinite(reverseLng);

  if (!q && !isReverse) {
    res.status(400).json({ ok: false, spokenBrief: 'A place, address, or coordinates are required.' });
    return;
  }

  const userLat = userLocation?.lat != null ? Number(userLocation.lat) : NaN;
  const userLng = userLocation?.lng != null ? Number(userLocation.lng) : NaN;

  // 1. Google Geocoding API (production, keyed)
  if (GOOGLE_MAPS_API_KEY) {
    try {
      let url: string;
      if (isReverse) {
        url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${reverseLat},${reverseLng}&key=${GOOGLE_MAPS_API_KEY}`;
      } else {
        url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(q)}&key=${GOOGLE_MAPS_API_KEY}`;
        if (Number.isFinite(userLat) && Number.isFinite(userLng)) {
          const delta = 0.08;
          url += `&bounds=${userLat - delta},${userLng - delta}|${userLat + delta},${userLng + delta}`;
          url += `&region=us`;
        }
      }
      const resp = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (resp.ok) {
        const data = await resp.json();
        if (data.status === 'OK' && data.results && data.results.length > 0) {
          const top = data.results[0];
          return res.status(200).json({
            ok: true,
            provider: isReverse ? 'google-geocode-reverse' : 'google-geocoding',
            lat: top.geometry.location.lat,
            lng: top.geometry.location.lng,
            formattedAddress: top.formatted_address || q || `${reverseLat},${reverseLng}`,
          });
        }
      }
    } catch (err) {
      console.warn('Google Geocode server error:', err);
    }
  }

  // 2. OpenStreetMap Nominatim fallback (no key, degraded mode)
  try {
    let osmUrl: string;
    if (isReverse) {
      osmUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${reverseLat}&lon=${reverseLng}&zoom=18&addressdetails=1&accept-language=en-US`;
    } else {
      osmUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&limit=1`;
      if (Number.isFinite(userLat) && Number.isFinite(userLng)) {
        const delta = 0.08;
        osmUrl += `&viewbox=${userLng - delta},${userLat + delta},${userLng + delta},${userLat - delta}&bounded=0`;
      }
    }
    const osmResp = await fetch(osmUrl, {
      signal: AbortSignal.timeout(10000),
      headers: { 'Accept-Language': 'en-US' },
    });
    if (osmResp.ok) {
      const osmData = await osmResp.json();
      const top = isReverse ? osmData : (Array.isArray(osmData) ? osmData[0] : null);
      if (top && top.display_name) {
        return res.status(200).json({
          ok: true,
          provider: isReverse ? 'nominatim-reverse' : 'nominatim',
          lat: isReverse ? reverseLat : parseFloat(top.lat),
          lng: isReverse ? reverseLng : parseFloat(top.lon),
          formattedAddress: top.display_name || q || `${reverseLat},${reverseLng}`,
        });
      }
    }
  } catch (e) {
    console.warn('Nominatim fallback error:', e);
  }

  return res.status(200).json({
    ok: false,
    offlineOrUnavailable: true,
    spokenBrief: 'Place search is unavailable right now. Try a nearby landmark instead.',
  });
}
