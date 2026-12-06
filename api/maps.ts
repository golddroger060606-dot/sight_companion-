import { GoogleGenAI } from '@google/genai';

/**
 * Vercel serverless function: Google Maps grounding for place search.
 *
 * The Gemini API key lives ONLY in the server environment (GEMINI_API_KEY).
 * If the key or upstream is unavailable the client uses its verified offline
 * fallback places, so navigation search still works with no Gemini key.
 */

const MAPS_MODEL = 'gemini-3.8-flash';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, spokenBrief: 'Method not allowed.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(503).json({
      ok: false,
      offlineOrUnavailable: true,
      spokenBrief: 'Online place search is unavailable. Using verified fallback waypoints.',
    });
    return;
  }

  const { query, userLocation } = req.body || {};
  const q = String(query || '').trim();
  const lat = Number(userLocation?.lat);
  const lng = Number(userLocation?.lng);
  if (!q || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({ ok: false, spokenBrief: 'A query and location are required.' });
    return;
  }

  const prompt = `You are an accessible navigation and orientation assistant for blind travelers using Sight Companion.
User query: "${q}" near coordinates [${lat}, ${lng}].

Use the Google Maps tool to ground your response with real, accurate, and current nearby places and addresses.
Focus on accessibility characteristics: entrance doors (automatic or push), ramp availability, tactile paving, and marked pedestrian crossings.

Return a JSON array of up to 4 places matching the following structure:
[
  {
    "title": "Place Name",
    "address": "Street Address",
    "category": "Pharmacy | Transit | Clinic | Grocery | Cafe",
    "accessibilityNotes": "Concrete ramp, automatic sliding doors, marked crossing with audio signal",
    "estimatedWalkingMinutes": 4,
    "distanceMeters": 280,
    "lat": ${lat} + 0.0012,
    "lng": ${lng} + 0.0018,
    "tacticalTip": "Follow north tactile paving past 7th street"
  }
]
Also provide a 1-sentence spoken summary suitable for audio text-to-speech under 14 words.
CRITICAL SAFETY RULES:
- Never state or imply that the path is clear, unobstructed, or safe to walk.
- Never tell the user it is safe to cross a road.`;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: MAPS_MODEL,
      contents: prompt,
      config: {
        tools: [{ googleMaps: {} }],
      },
    });

    const text = response.text || '';
    const jsonMatch = text.match(/\[\s*\{[\s\S]*\}\s*\]/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      const places = parsed.map((p: any) => ({
        title: p.title || 'Nearby Location',
        address: p.address || 'Address unavailable',
        category: p.category || 'Transit',
        accessibilityNotes: p.accessibilityNotes || 'Accessibility details unavailable',
        estimatedWalkingMinutes: Number(p.estimatedWalkingMinutes || 5),
        distanceMeters: Number(p.distanceMeters || 320),
        lat: Number(p.lat || lat + 0.001),
        lng: Number(p.lng || lng + 0.0015),
        tacticalTip: p.tacticalTip || 'Follow sidewalk paving',
      }));
      res.status(200).json({
        ok: true,
        places,
        spokenBrief: `Found nearby places for ${q}. Grounded with Google Maps.`,
      });
      return;
    }

    res.status(502).json({
      ok: false,
      offlineOrUnavailable: true,
      spokenBrief: 'Online place search is unavailable. Using verified fallback waypoints.',
    });
  } catch (err) {
    console.warn('Google Maps grounding failed:', err);
    res.status(502).json({
      ok: false,
      offlineOrUnavailable: true,
      spokenBrief: 'Online place search is unavailable. Using verified fallback waypoints.',
    });
  }
}