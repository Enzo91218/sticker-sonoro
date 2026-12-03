import { StickerError } from '../domain/errors';

/** Codifica un canvas como WebP con el codificador del propio WebView. */
export async function canvasToWebp(canvas: HTMLCanvasElement | OffscreenCanvas, quality: number): Promise<Uint8Array> {
  const blob =
    canvas instanceof HTMLCanvasElement
      ? await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', quality))
      : await canvas.convertToBlob({ type: 'image/webp', quality });
  if (!blob || blob.type !== 'image/webp') {
    throw new StickerError('encoder-unavailable', 'Este dispositivo no puede crear imágenes WebP.');
  }
  return new Uint8Array(await blob.arrayBuffer());
}
