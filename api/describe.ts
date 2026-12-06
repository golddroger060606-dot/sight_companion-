import { GoogleGenAI } from '@google/genai';

/**
 * Vercel serverless function: optional, user-requested scene description.
 *
 * The Gemini API key lives ONLY in the server environment (GEMINI_API_KEY) and
 * is never shipped to the client bundle. The client calls this endpoint only
 * when online and only on an explicit user request. If the key or upstream is
 * unavailable the client is told scene description is unavailable and local
 * on-device detection continues unaffected.
 */

const VISION_MODEL = 'gemini-3.8-flash';

const SAFETY_PROMPT = `You are describing a camera snapshot for a blind or low-vision user who asked to "describe the scene".
Give 1-2 concise, concrete, factual sentences about the room or outdoor setting, lighting, signs, doorways, and general layout.
CRITICAL SAFETY RULES:
- Do NOT state or imply that the path is clear, unobstructed, or safe to walk.
- Do NOT issue navigation clearance decisions; real-time obstacle detection is handled locally on-device.
- Never say or imply that it is safe to cross a road.
- Respond with plain text only (no markdown, no JSON).`;

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, spokenSummary: 'Method not allowed.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(503).json({
      ok: false,
      offlineOrUnavailable: true,
      spokenSummary:
        'Scene description is unavailable right now. Local obstacle detection remains active.',
    });
    return;
  }

  const { imageBase64, mimeType } = req.body || {};
  const cleanBase64 = String(imageBase64 || '').replace(/^data:image\/\w+;base64,/, '');
  if (!cleanBase64) {
    res.status(400).json({ ok: false, spokenSummary: 'No image was provided to describe.' });
    return;
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: VISION_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: typeof mimeType === 'string' ? mimeType : 'image/jpeg',
                data: cleanBase64,
              },
            },
            { text: SAFETY_PROMPT },
          ],
        },
      ],
      config: {
        temperature: 0.2,
        topP: 0.8,
        maxOutputTokens: 256,
      },
    });

    const text = (response.text || '').trim();
    if (!text) {
      res.status(502).json({
        ok: false,
        offlineOrUnavailable: true,
        spokenSummary:
          'Scene description is unavailable right now. Local obstacle detection remains active.',
      });
      return;
    }

    res.status(200).json({ ok: true, spokenSummary: text });
  } catch (err) {
    console.warn('Optional Gemini scene description failed:', err);
    res.status(502).json({
      ok: false,
      offlineOrUnavailable: true,
      spokenSummary:
        'Scene description is unavailable right now. Local obstacle detection remains active.',
    });
  }
}