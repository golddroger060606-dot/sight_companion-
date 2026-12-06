import { describe, it, expect } from 'vitest';
import { sanitizeAiSpeech } from '../aiSpeechSafety';

describe('sanitizeAiSpeech', () => {
  it('neutralizes "path is clear" style claims', () => {
    expect(sanitizeAiSpeech('The path is clear ahead.')).toMatch(/not been verified/i);
    expect(sanitizeAiSpeech('The path is clear ahead.')).not.toMatch(/path is clear/i);
  });

  it('neutralizes "safe to cross" claims', () => {
    const out = sanitizeAiSpeech('It is safe to cross the road now.');
    expect(out).not.toMatch(/safe to cross/i);
  });

  it('leaves ordinary descriptions untouched', () => {
    const text = 'There is a bench and a doorway with warm lighting.';
    expect(sanitizeAiSpeech(text)).toBe(text);
  });
});