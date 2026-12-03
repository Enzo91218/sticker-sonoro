import { describe, expect, it } from 'vitest';
import { StickerError } from '../src/domain/errors';
import { TimeRange } from '../src/domain/time-range';

describe('TimeRange', () => {
  it('acorta el tramo al máximo permitido', () => {
    const r = TimeRange.create(2, 20, 30, 10);
    expect([r.start, r.end, r.duration]).toEqual([2, 12, 10]);
  });

  it('no se pasa del final del archivo', () => {
    const r = TimeRange.create(27, 35, 30, 10);
    expect([r.start, r.end]).toEqual([27, 30]);
  });

  it('el tramo inicial usa todo el archivo si es corto', () => {
    const r = TimeRange.initial(3.2, 5);
    expect([r.start, r.end]).toEqual([0, 3.2]);
  });

  it('rechaza tramos vacíos o inválidos', () => {
    expect(() => TimeRange.create(30, 30, 30, 5)).toThrow(StickerError);
    expect(() => TimeRange.create(Number.NaN, 2, 30, 5)).toThrow(StickerError);
  });

  it('corrige inicios negativos', () => {
    expect(TimeRange.create(-3, 4, 10, 5).start).toBe(0);
  });
});
