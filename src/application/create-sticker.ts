import { STICKER_LIMITS } from '../domain/limits';
import type { StickerBundle } from '../domain/sticker';
import type { AnimatedImageEncoder, Fit, ImageStickerEncoder, MediaProcessor, ProgressFn } from './ports';
import { resolveRange, type Segment, stickerBaseName } from './segments';

export type { Segment } from './segments';

/**
 * Crea los archivos para cargar a mano en el creador de stickers de WhatsApp.
 * No sabe nada de la interfaz, de Tauri ni de cómo se codifica.
 */
export class CreateSticker {
  constructor(
    private readonly images: ImageStickerEncoder,
    private readonly media: MediaProcessor,
    private readonly gifs: AnimatedImageEncoder,
  ) {}

  /** GIF animado + audio (hasta 10 s). */
  async fromGif(gif: Blob, audio: Segment, fit: Fit, onProgress?: ProgressFn): Promise<StickerBundle> {
    const name = stickerBaseName();
    const range = await resolveRange(this.media, audio, STICKER_LIMITS.imageAudioMaxSeconds, 'audio');
    const sticker = await this.gifs.encode(gif, name, fit, (p) => onProgress?.(p * 0.7));
    const sound = await this.media.extractAudio(audio.file, range, name, (p) => onProgress?.(0.7 + p * 0.3));
    return { mode: 'gif-audio', files: [sticker, sound] };
  }

  /** Imagen + audio (hasta 10 s). */
  async fromImage(image: Blob, audio: Segment, fit: Fit, onProgress?: ProgressFn): Promise<StickerBundle> {
    const name = stickerBaseName();
    const range = await resolveRange(this.media, audio, STICKER_LIMITS.imageAudioMaxSeconds, 'audio');
    const sticker = await this.images.encode(image, name, fit);
    onProgress?.(0.2);
    const sound = await this.media.extractAudio(audio.file, range, name, (p) => onProgress?.(0.2 + p * 0.8));
    return { mode: 'image-audio', files: [sticker, sound] };
  }

  /** Video con su propio sonido (hasta 10 s). */
  async fromVideo(video: Segment, fit: Fit, onProgress?: ProgressFn): Promise<StickerBundle> {
    const name = stickerBaseName();
    const range = await resolveRange(this.media, video, STICKER_LIMITS.videoMaxSeconds, 'both');
    const sticker = await this.media.makeVideoSticker(video.file, range, true, fit, name, (p) => onProgress?.(p * 0.8));
    const sound = await this.media.extractAudio(video.file, range, name, (p) => onProgress?.(0.8 + p * 0.2));
    return { mode: 'video-own-audio', files: [sticker, sound] };
  }

  /** Video + otro audio (ambos recortados a 10 s). */
  async fromVideoWithAudio(video: Segment, audio: Segment, fit: Fit, onProgress?: ProgressFn): Promise<StickerBundle> {
    const name = stickerBaseName();
    const max = STICKER_LIMITS.videoMaxSeconds;
    const videoRange = await resolveRange(this.media, video, max, 'video');
    const audioRange = await resolveRange(this.media, audio, Math.min(max, videoRange.duration), 'audio');
    const sticker = await this.media.makeVideoSticker(video.file, videoRange, false, fit, name, (p) =>
      onProgress?.(p * 0.7),
    );
    const sound = await this.media.extractAudio(audio.file, audioRange, name, (p) => onProgress?.(0.7 + p * 0.3));
    return { mode: 'video-custom-audio', files: [sticker, sound] };
  }
}
