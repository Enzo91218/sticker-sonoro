export type StickerErrorCode =
  | 'unsupported-file'
  | 'no-audio-track'
  | 'no-video-track'
  | 'invalid-range'
  | 'encoder-unavailable'
  | 'too-large';

/** Error de negocio con un mensaje listo para mostrar al usuario. */
export class StickerError extends Error {
  constructor(
    readonly code: StickerErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'StickerError';
  }
}
