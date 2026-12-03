import { describe, expect, it } from 'vitest';
import { ANIMATION_ATTEMPTS, nextAttemptIndex } from '../src/infrastructure/mediabunny-processor';

const LIMIT = 500 * 1024;

describe('nextAttemptIndex', () => {
  it('pasa al siguiente si se pasó por poco', () => {
    expect(nextAttemptIndex(ANIMATION_ATTEMPTS, 0, LIMIT * 1.1, LIMIT)).toBe(1);
  });

  it('salta varios intentos si se pasó por mucho', () => {
    const next = nextAttemptIndex(ANIMATION_ATTEMPTS, 1, LIMIT * 4, LIMIT);
    expect(next).toBeGreaterThan(3);
  });

  it('si nada parece entrar, prueba igual el último', () => {
    expect(nextAttemptIndex(ANIMATION_ATTEMPTS, 0, LIMIT * 1000, LIMIT)).toBe(ANIMATION_ATTEMPTS.length - 1);
  });

  it('después del último no hay más', () => {
    expect(nextAttemptIndex(ANIMATION_ATTEMPTS, ANIMATION_ATTEMPTS.length - 1, LIMIT * 2, LIMIT)).toBe(-1);
  });
});
