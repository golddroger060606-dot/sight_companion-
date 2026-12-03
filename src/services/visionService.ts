import { GoogleGenAI } from '@google/genai';

const getApiKey = () => {
  if (typeof process !== 'undefined' && process.env && process.env.GEMINI_API_KEY) {
    return process.env.GEMINI_API_KEY;
  }
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    return import.meta.env.VITE_GEMINI_API_KEY || '';
  }
  return '';
};

let aiInstance: GoogleGenAI | null = null;
function getGenAI(): GoogleGenAI | null {
  const key = getApiKey();
  if (!aiInstance && key) {
    aiInstance = new GoogleGenAI({ apiKey: key });
  }
  return aiInstance;
}

const VISION_MODEL = 'gemini-2.0-flash';

export interface SceneDescriptionResult {
  ok: boolean;
  spokenSummary: string;
  offlineOrUnavailable?: boolean;
}

export function isOnlineSceneDescriptionAvailable(): { available: boolean; reason?: string } {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { available: false, reason: 'Offline — internet connection required for Gemini scene description.' };
  }
  if (!getApiKey()) {
    return { available: false, reason: 'Gemini API key is not configured.' };
  }
  return { available: true };
}

/**
 * Optional, user-requested "describe the scene" helper using Gemini when online.
 * Never used for real-time obstacle warnings and never decides whether a path is clear.
 */
export async function describeSceneWithGemini(base64Image: string): Promise<SceneDescriptionResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      offlineOrUnavailable: true,
      spokenSummary: 'Internet is unavailable. Cannot describe the scene with Gemini right now.',
    };
  }

  const ai = getGenAI();
  const cleanBase64 = base64Image.replace(/^data:image\/\w+;base64,/, '');

  if (!ai) {
    return {
      ok: false,
      offlineOrUnavailable: true,
      spokenSummary: 'Online scene description is not configured. Local obstacle detection remains active.',
    };
  }

  if (!cleanBase64) {
    return {
      ok: false,
      spokenSummary: 'Start the camera first so a frame can be described.',
    };
  }

  const prompt = `You are describing a camera snapshot for a blind or low-vision user who asked to "describe the scene".
Give 1-2 concise, concrete, factual sentences about the room or outdoor setting, lighting, signs, doorways, and general layout.
CRITICAL SAFETY RULES:
- Do NOT state or imply that the path is clear, unobstructed, or safe to walk.
- Do NOT issue navigation clearance decisions; real-time obstacle detection is handled locally on-device.
- Respond with plain text only (no markdown, no JSON).`;

  try {
    const response = await ai.models.generateContent({
      model: VISION_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: 'image/jpeg',
                data: cleanBase64,
              },
            },
            { text: prompt },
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
      return {
        ok: false,
        spokenSummary: 'Could not obtain a scene description from Gemini.',
      };
    }

    return {
      ok: true,
      spokenSummary: text,
    };
  } catch (err) {
    console.warn('Optional Gemini scene description failed:', err);
    return {
      ok: false,
      offlineOrUnavailable: true,
      spokenSummary: 'Scene description request failed. Local obstacle detection remains active.',
    };
  }
}
