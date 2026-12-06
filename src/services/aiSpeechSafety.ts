/**
 * Defensive guard for any AI-generated text before it is spoken or displayed.
 *
 * The server prompts already forbid clearance claims, but we never trust model
 * output blindly: strip/rewrite any phrase that could imply the path is clear
 * or that crossing a road is safe.
 */
export function sanitizeAiSpeech(text: string): string {
  if (!text) return '';

  let safe = text;

  safe = safe.replace(
    /\b(?:the\s+)?path\s+is\s+(?:clear|unobstructed|safe|free of obstacles)\b/gi,
    'the path has not been verified'
  );
  safe = safe.replace(
    /\b(?:it\s+is|it's)\s+safe\s+to\s+(?:cross|walk|proceed)\b/gi,
    'crossing safety has not been verified'
  );
  safe = safe.replace(
    /\b(?:clear|unobstructed)\s+to\s+walk\b/gi,
    'not verified for walking'
  );
  safe = safe.replace(
    /\b(?:safe\s+to\s+cross|clear\s+to\s+cross)\b/gi,
    'crossing safety has not been verified'
  );

  return safe.trim();
}