import { describe, expect, it } from 'vitest';
import { pickFrames } from '../src/infrastructure/frame-timing';

describe('pickFrames', () => {
  it('conserva todos los cuadros si no pasan del límite de fps', () => {
    expect(pickFrames([100, 100, 100], 15, 10_000)).toEqual([
      { index: 0, durationMs: 100 },
      { index: 1, durationMs: 100 },
      { index: 2, durationMs: 100 },
    ]);
  });

  it('salta cuadros muy seguidos y alarga el anterior', () => {
    // 6 cuadros de 20 ms a 10 fps: queda uno cada 100 ms como máximo.
    const picked = pickFrames([20, 20, 20, 20, 20, 20], 10, 10_000);
    expect(picked.map((f) => f.index)).toEqual([0, 5]);
    expect(picked.reduce((s, f) => s + f.durationMs, 0)).toBe(120);
  });

  it('no pierde fluidez cuando los tiempos no coinciden con la grilla', () => {
    // GIF a 25 fps (40 ms) con tope de 20 fps: deben quedar cerca de 20 cuadros por segundo, no 12,5.
    const picked = pickFrames(Array(75).fill(40), 20, 10_000);
    expect(picked.length).toBeGreaterThanOrEqual(54);
    expect(picked.length).toBeLessThanOrEqual(61);
    expect(picked.reduce((s, f) => s + f.durationMs, 0)).toBe(3000);
  });

  it('trata los retrasos de 0-10 ms como 100 ms, igual que el navegador', () => {
    expect(pickFrames([0, 10], 15, 10_000)).toEqual([
      { index: 0, durationMs: 100 },
      { index: 1, durationMs: 100 },
    ]);
  });

  it('corta la animación en la duración máxima', () => {
    const picked = pickFrames(Array(50).fill(500), 15, 10_000);
    expect(picked).toHaveLength(20);
    expect(picked.reduce((s, f) => s + f.durationMs, 0)).toBe(10_000);
  });
});
