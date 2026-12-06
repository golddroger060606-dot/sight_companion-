/**
 * Vercel serverless function: pre-flight diagnostics report.
 *
 * Returns plain-language PASS/FAIL status for server-visible items, with
 * secret keys shown only as "set / not set" plus the last 4 characters. Never
 * returns a full key value.
 */

function last4(value: string | undefined): string | null {
  if (!value) return null;
  return value.slice(-4);
}

export default async function handler(_req: any, res: any) {
  const geminiKey = process.env.GEMINI_API_KEY;
  const mapsKey = process.env.GOOGLE_MAPS_API_KEY;

  const geminiConfigured = Boolean(geminiKey);
  const mapsConfigured = Boolean(mapsKey);

  const services: Array<{ service: string; provider: string; status: 'working' | 'missing key' | 'quota' | 'blocked' | 'not configured'; nextStep: string }> = [
    {
      service: 'Language understanding (chat)',
      provider: 'Gemini (server-side /api/nlu)',
      status: geminiConfigured ? 'working' : 'missing key',
      nextStep: geminiConfigured
        ? 'Test /api/nlu with a real request.'
        : 'Set GEMINI_API_KEY in Vercel server environment variables (no VITE_ prefix), then redeploy.',
    },
    {
      service: 'Scene description',
      provider: 'Gemini (server-side /api/describe)',
      status: geminiConfigured ? 'working' : 'missing key',
      nextStep: geminiConfigured
        ? 'Test /api/describe with an image.'
        : 'Set GEMINI_API_KEY in Vercel server environment variables, then redeploy.',
    },
    {
      service: 'Place search / geocoding',
      provider: 'Google Geocoding (server-side /api/geocode), Nominatim fallback',
      status: mapsConfigured ? 'working' : 'not configured',
      nextStep: mapsConfigured
        ? 'Test /api/geocode with a real address.'
        : 'Create a Google Maps API key (Geocoding API), set GOOGLE_MAPS_API_KEY in Vercel server variables, restrict by API, redeploy.',
    },
    {
      service: 'Walking route',
      provider: 'Google Routes (server-side /api/route), OSRM demo fallback',
      status: mapsConfigured ? 'working' : 'not configured',
      nextStep: mapsConfigured
        ? 'Test /api/route with real origin/destination.'
        : 'Choose a routing provider and record it in docs/decisions.md, then set GOOGLE_MAPS_API_KEY.',
    },
  ];

  const allCritical = services.every((s) => s.status === 'working');

  res.status(200).json({
    ok: true,
    generatedAt: new Date().toISOString(),
    secureContextHint: 'Serve over HTTPS (Vercel) or via the Android app so geolocation/speech work.',
    serverKeys: {
      GEMINI_API_KEY: geminiConfigured ? `set (…${last4(geminiKey)})` : 'not set',
      GOOGLE_MAPS_API_KEY: mapsConfigured ? `set (…${last4(mapsKey)})` : 'not set',
    },
    allCritical,
    spokenSummary: allCritical
      ? 'Navigation ready.'
      : services.find((s) => s.status !== 'working')?.nextStep || 'Fix the first failing service.',
    services,
  });
}
