/**
 * Optional, user-requested "describe the scene" helper.
 *
 * The Gemini API key is NEVER used in the client. This module calls the
 * server-side `/api/describe` function, which holds the key in a server
 * environment variable. It is only invoked when online and only on an explicit
 * user request. If the endpoint or upstream is unavailable the caller is told
 * scene description is unavailable and local on-device detection continues.
 *
 * Never used for real-time obstacle warnings and never decides whether a path
 * is clear.
 */

import { sanitizeAiSpeech } from './aiSpeechSafety';

export interface SceneDescriptionResult {
  ok: boolean;
  spokenSummary: string;
  offlineOrUnavailable?: boolean;
}

const UNAVAILABLE_MESSAGE =
  'Scene description is unavailable right now. Local obstacle detection remains active.';

export function isOnlineSceneDescriptionAvailable(): { available: boolean; reason?: string } {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      available: false,
      reason: 'Offline — internet connection required for scene description.',
    };
  }
  return { available: true };
}

export async function describeSceneWithGemini(base64Image: string): Promise<SceneDescriptionResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      offlineOrUnavailable: true,
      spokenSummary: 'Internet is unavailable. Cannot describe the scene right now.',
    };
  }

  const cleanBase64 = base64Image.replace(/^data:image\/\w+;base64,/, '');
  if (!cleanBase64) {
    return {
      ok: false,
      spokenSummary: 'Start the camera first so a frame can be described.',
    };
  }

  try {
    const resp = await fetch('/api/describe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: cleanBase64, mimeType: 'image/jpeg' }),
    });

    const data = await resp.json().catch(() => ({}));

    if (!resp.ok || !data?.ok) {
      return {
        ok: false,
        offlineOrUnavailable: data?.offlineOrUnavailable ?? true,
        spokenSummary: data?.spokenSummary || UNAVAILABLE_MESSAGE,
      };
    }

    return {
      ok: true,
      spokenSummary: sanitizeAiSpeech(data.spokenSummary || '') || UNAVAILABLE_MESSAGE,
    };
  } catch (err) {
    console.warn('Optional scene description request failed:', err);
    return {
      ok: false,
      offlineOrUnavailable: true,
      spokenSummary: UNAVAILABLE_MESSAGE,
    };
  }
}