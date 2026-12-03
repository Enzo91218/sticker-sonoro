import type { Fit, ImageStickerEncoder } from '../application/ports';
import { StickerError } from '../domain/errors';
import { STICKER_LIMITS } from '../domain/limits';
import type { OutputFile } from '../domain/sticker';
import { buildStaticWebp, type StickerPackInfo } from './webp-mux';

/**
 * Codifica stickers WebP con el canvas del propio WebView (WebView2 en Windows,
 * Android System WebView en Android). No necesita librerías extra.
 */
export class CanvasWebpEncoder implements ImageStickerEncoder {
  constructor(private readonly pack: StickerPackInfo) {}

  async encode(image: Blob, baseName: string, fit: Fit): Promise<OutputFile> {
    const bitmap = await createImageBitmap(image).catch(() => {
      throw new StickerError('unsupported-file', 'No se pudo leer la imagen. Prueba con PNG, JPG, WebP o GIF.');
    });

    const size = STICKER_LIMITS.sizePx;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const scale =
      fit === 'cover'
        ? Math.max(size / bitmap.width, size / bitmap.height)
        : Math.min(size / bitmap.width, size / bitmap.height);
    const w = bitmap.width * scale;
    const h = bitmap.height * scale;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h);
    bitmap.close();

    // Baja la calidad de a poco hasta entrar en el límite de peso.
    for (const quality of [0.92, 0.85, 0.75, 0.65, 0.5, 0.35, 0.2]) {
      const blob = await toBlob(canvas, quality);
      if (blob.type !== 'image/webp') {
        throw new StickerError('encoder-unavailable', 'Este dispositivo no puede crear imágenes WebP.');
      }
      const data = buildStaticWebp(new Uint8Array(await blob.arrayBuffer()), size, size, this.pack);
      if (data.byteLength <= STICKER_LIMITS.staticMaxBytes) {
        return { kind: 'sticker-image', name: `${baseName}.webp`, mimeType: 'image/webp', data, width: size, height: size };
      }
    }
    throw new StickerError('too-large', 'La imagen tiene demasiado detalle para entrar en 100 KB.');
  }
}

const toBlob = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob falló'))), 'image/webp', quality),
  );
