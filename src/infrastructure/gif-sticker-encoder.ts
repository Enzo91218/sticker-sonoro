import type { AnimatedImageEncoder, Fit, ProgressFn } from '../application/ports';
import { StickerError } from '../domain/errors';
import { STICKER_LIMITS } from '../domain/limits';
import type { OutputFile } from '../domain/sticker';
import { canvasToWebp } from './canvas-to-webp';
import { pickFrames } from './frame-timing';
import { ANIMATION_ATTEMPTS } from './mediabunny-processor';
import { buildAnimatedWebp, type StickerPackInfo } from './webp-mux';

/** Un GIF necesita menos cuadros por segundo que un video para verse fluido; empieza un poco más alto. */
const GIF_ATTEMPTS = [{ size: 512, fps: 20, quality: 0.7 }, ...ANIMATION_ATTEMPTS];

/**
 * Convierte un GIF animado en un sticker WebP animado con `ImageDecoder` (WebCodecs),
 * que ya trae el WebView. Respeta la transparencia y los tiempos de cada cuadro.
 */
export class GifStickerEncoder implements AnimatedImageEncoder {
  constructor(private readonly pack: StickerPackInfo) {}

  async encode(gif: Blob, baseName: string, fit: Fit, onProgress?: ProgressFn): Promise<OutputFile> {
    if (typeof ImageDecoder === 'undefined' || !(await ImageDecoder.isTypeSupported('image/gif'))) {
      throw new StickerError('encoder-unavailable', 'Este dispositivo no puede leer GIF animados. Actualiza el WebView.');
    }
    const decoder = new ImageDecoder({ data: await gif.arrayBuffer(), type: 'image/gif' });
    try {
      await Promise.all([decoder.tracks.ready, decoder.completed]).catch(() => {
        throw new StickerError('unsupported-file', 'No se pudo leer el GIF.');
      });
      const durations = await frameDurations(decoder);
      if (!durations.length) throw new StickerError('unsupported-file', 'Ese GIF no tiene cuadros.');

      for (const [n, attempt] of GIF_ATTEMPTS.entries()) {
        const picked = pickFrames(durations, attempt.fps, STICKER_LIMITS.gifMaxSeconds * 1000);
        const canvas = new OffscreenCanvas(attempt.size, attempt.size);
        const ctx = canvas.getContext('2d')!;
        ctx.imageSmoothingQuality = 'high';

        const frames: Uint8Array[] = [];
        for (const { index } of picked) {
          const { image } = await decoder.decode({ frameIndex: index });
          try {
            ctx.clearRect(0, 0, attempt.size, attempt.size);
            drawFitted(ctx, image, attempt.size, fit);
          } finally {
            image.close();
          }
          frames.push(await canvasToWebp(canvas, attempt.quality));
          onProgress?.((n + frames.length / picked.length) / GIF_ATTEMPTS.length);
        }

        const data = buildAnimatedWebp(frames, picked.map((f) => f.durationMs), attempt.size, attempt.size, this.pack);
        if (data.byteLength <= STICKER_LIMITS.animatedMaxBytes) {
          onProgress?.(1);
          return {
            kind: 'sticker-animated',
            name: `${baseName}.webp`,
            mimeType: 'image/webp',
            data,
            width: attempt.size,
            height: attempt.size,
          };
        }
      }
      throw new StickerError('too-large', 'Ese GIF es demasiado pesado para un sticker de 500 KB. Prueba uno más corto.');
    } finally {
      decoder.close();
    }
  }
}

/** Duración de cada cuadro en milisegundos (ImageDecoder la da en microsegundos). */
async function frameDurations(decoder: ImageDecoder): Promise<number[]> {
  const count = decoder.tracks.selectedTrack?.frameCount ?? 0;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const { image } = await decoder.decode({ frameIndex: i });
    out.push((image.duration ?? 100_000) / 1000);
    image.close();
  }
  return out;
}

function drawFitted(ctx: OffscreenCanvasRenderingContext2D, frame: VideoFrame, size: number, fit: Fit) {
  const fw = frame.displayWidth;
  const fh = frame.displayHeight;
  const scale = fit === 'cover' ? Math.max(size / fw, size / fh) : Math.min(size / fw, size / fh);
  const w = fw * scale;
  const h = fh * scale;
  ctx.drawImage(frame, (size - w) / 2, (size - h) / 2, w, h);
}
