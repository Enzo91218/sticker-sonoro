import { StickerError } from '../domain/errors';
import { STICKER_LIMITS } from '../domain/limits';
import type { OutputFile, StickerMode } from '../domain/sticker';
import type { TimeRange } from '../domain/time-range';
import type {
  AnimatedImageEncoder,
  Fit,
  ImageStickerEncoder,
  MediaProcessor,
  ProgressFn,
  WhatsAppGateway,
} from './ports';
import { resolveRange, type Segment, stickerBaseName } from './segments';

export interface SendInput {
  mode: StickerMode;
  /** Imagen (modo imagen) o video. */
  visual: Segment;
  /** Audio aparte (no se usa en "video con su sonido"). */
  audio: Segment | null;
  fit: Fit;
  /** Número con código de país o JID de grupo. */
  to: string;
}

export interface SentSticker {
  sticker: OutputFile;
  voice: OutputFile;
}

/**
 * Arma el sticker con el audio incluido y lo envía por WhatsApp.
 * El sticker va en WebP (estático o animado) y el audio como nota de voz Opus,
 * que es lo que WhatsApp reproduce dentro del sticker.
 */
export class SendSticker {
  constructor(
    private readonly images: ImageStickerEncoder,
    private readonly media: MediaProcessor,
    private readonly gifs: AnimatedImageEncoder,
    private readonly whatsapp: WhatsAppGateway,
  ) {}

  async execute(input: SendInput, onProgress?: ProgressFn): Promise<SentSticker> {
    if (!input.to.trim()) throw new StickerError('invalid-range', 'Elige a quién enviarlo.');
    const name = stickerBaseName();
    const { sticker, voice } = await this.prepare(input, name, (p) => onProgress?.(p * 0.85));

    await this.whatsapp.send({
      to: input.to,
      sticker: sticker.data,
      animated: sticker.kind === 'sticker-animated',
      width: sticker.width ?? STICKER_LIMITS.sizePx,
      height: sticker.height ?? STICKER_LIMITS.sizePx,
      audio: voice.data,
      audioSeconds: Math.max(1, Math.round(voice.seconds ?? 1)),
    });
    onProgress?.(1);
    return { sticker, voice };
  }

  private async prepare(input: SendInput, name: string, onProgress: ProgressFn): Promise<SentSticker> {
    const { mode, visual, audio, fit } = input;

    if (mode === 'image-audio' || mode === 'gif-audio') {
      if (!audio) throw new StickerError('no-audio-track', 'Falta el audio.');
      const range = await resolveRange(this.media, audio, STICKER_LIMITS.imageAudioMaxSeconds, 'audio');
      const split = mode === 'gif-audio' ? 0.7 : 0.3;
      const sticker =
        mode === 'gif-audio'
          ? await this.gifs.encode(visual.file, name, fit, (p) => onProgress(p * split))
          : await this.images.encode(visual.file, name, fit);
      onProgress(split);
      const voice = await this.voice(audio.file, range, name, (p) => onProgress(split + p * (1 - split)));
      return { sticker, voice };
    }

    const max = STICKER_LIMITS.videoMaxSeconds;
    const ownAudio = mode === 'video-own-audio';
    const videoRange = await resolveRange(this.media, visual, max, ownAudio ? 'both' : 'video');
    const sticker = await this.media.makeAnimatedSticker(visual.file, videoRange, fit, name, (p) => onProgress(p * 0.75));

    if (ownAudio) {
      return { sticker, voice: await this.voice(visual.file, videoRange, name, (p) => onProgress(0.75 + p * 0.25)) };
    }
    if (!audio) throw new StickerError('no-audio-track', 'Falta el audio.');
    const audioRange = await resolveRange(this.media, audio, Math.min(max, videoRange.duration), 'audio');
    return { sticker, voice: await this.voice(audio.file, audioRange, name, (p) => onProgress(0.75 + p * 0.25)) };
  }

  private voice(file: Blob, range: TimeRange, name: string, onProgress: ProgressFn) {
    return this.media.extractVoiceNote(file, range, name, onProgress);
  }
}
