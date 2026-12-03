/**
 * Límites de los stickers con audio de WhatsApp.
 *
 * WhatsApp todavía no publicó una especificación oficial; estos valores salen de
 * las versiones beta (WABetaInfo, oct-nov 2026) y de los requisitos conocidos de
 * los stickers normales. Si WhatsApp los cambia, solo hay que tocar este archivo.
 */
export const STICKER_LIMITS = {
  /** Lado del sticker en píxeles (siempre cuadrado). */
  sizePx: 512,
  /** Audio máximo de un sticker de imagen. */
  imageAudioMaxSeconds: 10,
  /** Duración máxima de un sticker de video y de su audio (WhatsApp: animación de hasta 10 s). */
  videoMaxSeconds: 10,
  /** Duración máxima de la animación de un GIF (el audio usa el límite de imagen). */
  gifMaxSeconds: 10,
  /** Peso máximo de un sticker estático. */
  staticMaxBytes: 100 * 1024,
  /** Peso máximo de un sticker animado / de video. */
  animatedMaxBytes: 500 * 1024,
  /** Duración mínima que tiene sentido recortar. */
  minSeconds: 0.5,
} as const;
