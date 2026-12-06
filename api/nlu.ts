import { GoogleGenAI } from '@google/genai';

/**
 * Vercel serverless function: conversational NLU fallback.
 *
 * The Gemini API key lives ONLY in the server environment (GEMINI_API_KEY).
 * The client keeps a full local intent parser and only calls this endpoint for
 * open-ended chat when online. If the key or upstream is unavailable the client
 * falls back to its local response, so the app works with no Gemini key at all.
 */

const CHAT_MODEL = 'gemini-3.8-flash';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, spokenResponse: 'Method not allowed.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(503).json({
      ok: false,
      offlineOrUnavailable: true,
      spokenResponse: 'Online chat is unavailable. Local commands still work.',
    });
    return;
  }

  const { userInput, context } = req.body || {};
  const query = String(userInput || '').trim();
  if (!query) {
    res.status(400).json({ ok: false, spokenResponse: 'No request was provided.' });
    return;
  }

  const historyContext = Array.isArray(context?.conversationHistory)
    ? context.conversationHistory
        .slice(-6)
        .map((m: any) => `${m?.sender === 'user' ? 'User' : 'Assistant'}: ${m?.text ?? ''}`)
        .join('\n')
    : '';
  const userName = context?.userProfile?.userName || 'Alex Morgan';

  const prompt = `You are the conversational assistive AI engine for "Sight Companion", a smart vision assistant for blind and low-vision users. User: ${userName}.

Conversation history:
${historyContext || 'No previous messages.'}

User query: "${query}"

Provide a concise, helpful, direct response suitable for text chat and speech synthesis.
CRITICAL SAFETY RULES:
- Never state or imply that the path is clear, unobstructed, or safe to walk.
- Never tell the user it is safe to cross a road.
- Do not issue navigation clearance decisions; obstacle detection is handled locally on-device.
Respond ONLY with this exact JSON structure (no markdown code blocks):
{
  "actionType": "general_chat",
  "spokenResponse": "Concise verbal response under 25 words",
  "fullChatResponse": "Helpful detailed response"
}`;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: CHAT_MODEL,
      contents: prompt,
      config: {
        temperature: 0.3,
        maxOutputTokens: 512,
      },
    });

    const rawText = response.text || '{}';
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : JSON.parse(rawText);

    res.status(200).json({
      ok: true,
      actionType: 'general_chat',
      spokenResponse: parsed.spokenResponse || 'Here is what I found.',
      fullChatResponse: parsed.fullChatResponse || parsed.spokenResponse || 'Understood.',
    });
  } catch (err) {
    console.warn('Gemini conversational NLU failed:', err);
    res.status(502).json({
      ok: false,
      offlineOrUnavailable: true,
      spokenResponse: 'Online chat is unavailable. Local commands still work.',
    });
  }
}