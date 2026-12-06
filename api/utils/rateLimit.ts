// Shared fixed-window rate limiter for Vercel serverless functions.
// Keyed by client IP + endpoint. Best-effort (per-instance memory); fine for
// basic abuse protection on a low-traffic assistive app.
const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS = 20;

type Window = { count: number; resetAt: number };
const windows = new Map<string, Window>();

function clientIp(req: any): string {
  const forwarded = req?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim() || 'unknown';
  }
  return req?.socket?.remoteAddress ?? 'unknown';
}

export function rateLimit(
  req: any,
  endpoint: string
): { allowed: boolean; remaining: number; resetAt: number; limit: number } {
  const key = `${clientIp(req)}:${endpoint}`;
  const now = Date.now();
  let window = windows.get(key);
  if (!window || now >= window.resetAt) {
    window = { count: 0, resetAt: now + WINDOW_MS };
    windows.set(key, window);
  }
  window.count += 1;
  const remaining = Math.max(0, MAX_REQUESTS - window.count);
  return {
    allowed: window.count <= MAX_REQUESTS,
    remaining,
    resetAt: window.resetAt,
    limit: MAX_REQUESTS,
  };
}
