import { StickerError } from './errors';
import { STICKER_LIMITS } from './limits';

/** Tramo de un archivo multimedia, en segundos. Siempre válido una vez creado. */
export class TimeRange {
  private constructor(
    readonly start: number,
    readonly end: number,
  ) {}

  get duration(): number {
    return this.end - this.start;
  }

  /**
   * Crea un tramo que respeta la duración del archivo y el máximo permitido.
   * Si el tramo pedido es más largo que el máximo, se acorta desde el final.
   */
  static create(start: number, end: number, mediaDuration: number, maxSeconds: number): TimeRange {
    if (![start, end, mediaDuration, maxSeconds].every(Number.isFinite)) {
      throw new StickerError('invalid-range', 'El tramo elegido no es válido.');
    }
    const safeStart = clamp(start, 0, mediaDuration);
    const safeEnd = clamp(Math.min(end, safeStart + maxSeconds), safeStart, mediaDuration);
    if (safeEnd - safeStart < Math.min(STICKER_LIMITS.minSeconds, mediaDuration)) {
      throw new StickerError('invalid-range', 'El tramo es demasiado corto.');
    }
    return new TimeRange(round(safeStart), round(safeEnd));
  }

  /** Tramo por defecto: desde el inicio hasta el máximo permitido. */
  static initial(mediaDuration: number, maxSeconds: number): TimeRange {
    return TimeRange.create(0, maxSeconds, mediaDuration, maxSeconds);
  }
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
const round = (v: number) => Math.round(v * 1000) / 1000;
