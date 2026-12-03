import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  CanvasSink,
  Conversion,
  type ConversionOptions,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  Input,
  Mp4OutputFormat,
  OggOutputFormat,
  Output,
} from 'mediabunny';
import type { Fit, MediaProcessor, ProgressFn } from '../application/ports';
import { StickerError } from '../domain/errors';
import { STICKER_LIMITS } from '../domain/limits';
import type { MediaInfo, OutputFile } from '../domain/sticker';
import type { TimeRange } from '../domain/time-range';
import { canvasToWebp } from './canvas-to-webp';
import { buildAnimatedWebp, type StickerPackInfo } from './webp-mux';

const AUDIO_BITRATE = 96_000;
const AUDIO_IN_VIDEO_BITRATE = 64_000;
const MAX_FPS = 30;
const VOICE_BITRATE = 48_000;

/** Intentos para que el WebP animado entre en 500 KB: tamaño, cuadros por segundo y calidad. */
export const ANIMATION_ATTEMPTS = [
  { size: 512, fps: 15, quality: 0.6 },
  { size: 512, fps: 12, quality: 0.45 },
  { size: 512, fps: 10, quality: 0.35 },
  { size: 384, fps: 10, quality: 0.4 },
  { size: 320, fps: 10, quality: 0.35 },
  { size: 320, fps: 8, quality: 0.25 },
  // Para clips largos (hasta 10 s) con mucho movimiento.
  { size: 256, fps: 8, quality: 0.3 },
  { size: 256, fps: 6, quality: 0.25 },
];

type Attempt = (typeof ANIMATION_ATTEMPTS)[number];

/**
 * Siguiente intento que tiene chance de entrar en el límite, estimando el peso por
 * cuadros × píxeles × calidad. Así un clip de 10 s no se recodifica entero en cada paso.
 * El margen (1.3) cubre que la estimación es aproximada.
 */
export function nextAttemptIndex(attempts: readonly Attempt[], failed: number, bytes: number, limit: number): number {
  const from = attempts[failed];
  for (let i = failed + 1; i < attempts.length; i++) {
    const to = attempts[i];
    const estimate = bytes * (to.fps / from.fps) * (to.size / from.size) ** 2 * (to.quality / from.quality);
    if (estimate <= limit * 1.3) return i;
  }
  return attempts.length - 1 > failed ? attempts.length - 1 : -1;
}

/**
 * Procesa audio y video con Mediabunny, que usa los codificadores de hardware del
 * sistema a través de WebCodecs. Así no hace falta empaquetar FFmpeg (~80 MB).
 */
export class MediabunnyProcessor implements MediaProcessor {
  constructor(private readonly pack: StickerPackInfo) {}

  async probe(file: Blob): Promise<MediaInfo> {
    const input = openInput(file);
    try {
      const [duration, audio, video] = await Promise.all([
        input.computeDuration(),
        input.getPrimaryAudioTrack(),
        input.getPrimaryVideoTrack(),
      ]);
      return { duration, hasAudio: audio !== null, hasVideo: video !== null };
    } catch {
      throw new StickerError('unsupported-file', 'No se reconoce el formato de ese archivo.');
    } finally {
      input.dispose();
    }
  }

  async extractAudio(file: Blob, range: TimeRange, baseName: string, onProgress?: ProgressFn): Promise<OutputFile> {
    const codec = await getFirstEncodableAudioCodec(['aac', 'opus'], { bitrate: AUDIO_BITRATE });
    if (!codec) throw new StickerError('encoder-unavailable', 'Este dispositivo no puede codificar audio.');

    const isAac = codec === 'aac';
    const data = await convert(
      file,
      isAac ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new OggOutputFormat(),
      {
        video: { discard: true },
        audio: { codec, bitrate: AUDIO_BITRATE, forceTranscode: true },
        trim: { start: range.start, end: range.end },
      },
      onProgress,
    );
    return {
      kind: 'audio',
      name: `${baseName}-audio.${isAac ? 'm4a' : 'ogg'}`,
      mimeType: isAac ? 'audio/mp4' : 'audio/ogg',
      data,
    };
  }

  async extractVoiceNote(file: Blob, range: TimeRange, baseName: string, onProgress?: ProgressFn): Promise<OutputFile> {
    if (!(await getFirstEncodableAudioCodec(['opus'], { numberOfChannels: 1, sampleRate: 48_000 }))) {
      throw new StickerError('encoder-unavailable', 'Este dispositivo no puede codificar audio Opus.');
    }
    const data = await convert(
      file,
      new OggOutputFormat(),
      {
        video: { discard: true },
        audio: { codec: 'opus', bitrate: VOICE_BITRATE, numberOfChannels: 1, sampleRate: 48_000, forceTranscode: true },
        trim: { start: range.start, end: range.end },
      },
      onProgress,
    );
    return { kind: 'audio', name: `${baseName}-voz.ogg`, mimeType: 'audio/ogg; codecs=opus', data, seconds: range.duration };
  }

  async makeAnimatedSticker(
    file: Blob,
    range: TimeRange,
    fit: Fit,
    baseName: string,
    onProgress?: ProgressFn,
  ): Promise<OutputFile> {
    const input = openInput(file);
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new StickerError('no-video-track', 'Ese archivo no es un video.');
      if (!(await track.canDecode())) throw new StickerError('unsupported-file', 'No se puede leer el video de ese archivo.');

      const total = ANIMATION_ATTEMPTS.length;
      // Clips largos: arranca con menos cuadros por segundo.
      let n = range.duration > 6 ? 1 : 0;
      while (n >= 0) {
        const attempt = ANIMATION_ATTEMPTS[n];
        const sink = new CanvasSink(track, { width: attempt.size, height: attempt.size, fit, alpha: true, poolSize: 1 });
        const step = 1 / attempt.fps;
        const times: number[] = [];
        for (let t = range.start; t < range.end - step / 2; t += step) times.push(t);

        const frames: Uint8Array[] = [];
        let last: Uint8Array | null = null;
        for await (const wrapped of sink.canvasesAtTimestamps(times)) {
          // Si falta un cuadro (p. ej. antes del primero), repite el anterior.
          const frame: Uint8Array | null = wrapped ? await canvasToWebp(wrapped.canvas, attempt.quality) : last;
          if (frame) frames.push((last = frame));
          onProgress?.(Math.min(0.99, (n + frames.length / times.length) / total));
        }
        if (!frames.length) throw new StickerError('unsupported-file', 'No se pudieron leer cuadros del video.');

        const data = buildAnimatedWebp(frames, Math.round(1000 / attempt.fps), attempt.size, attempt.size, this.pack);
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
        n = nextAttemptIndex(ANIMATION_ATTEMPTS, n, data.byteLength, STICKER_LIMITS.animatedMaxBytes);
      }
      throw new StickerError('too-large', 'No se pudo dejar el sticker animado por debajo de 500 KB. Prueba un tramo más corto.');
    } finally {
      input.dispose();
    }
  }

  async makeVideoSticker(
    file: Blob,
    range: TimeRange,
    keepAudio: boolean,
    fit: Fit,
    baseName: string,
    onProgress?: ProgressFn,
  ): Promise<OutputFile> {
    const size = STICKER_LIMITS.sizePx;
    const videoCodec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: size, height: size });
    if (!videoCodec) throw new StickerError('encoder-unavailable', 'Este dispositivo no puede codificar video.');
    const audioCodec = keepAudio ? await getFirstEncodableAudioCodec(['aac', 'opus']) : null;

    // Reparte el límite de 500 KB entre video y audio, con un margen para el contenedor.
    const budgetBps = ((STICKER_LIMITS.animatedMaxBytes * 8) / range.duration) * 0.9;
    const audioBps = audioCodec ? AUDIO_IN_VIDEO_BITRATE : 0;
    let videoBps = Math.max(150_000, budgetBps - audioBps);

    for (let attempt = 0; attempt < 3; attempt++) {
      const data = await convert(
        file,
        new Mp4OutputFormat({ fastStart: 'in-memory' }),
        {
          video: async (track) => {
            const stats = await track.computePacketStats(60);
            return {
              codec: videoCodec,
              width: size,
              height: size,
              fit,
              bitrate: Math.round(videoBps),
              frameRate: stats.averagePacketRate > MAX_FPS ? MAX_FPS : undefined,
              forceTranscode: true,
            };
          },
          audio: audioCodec
            ? { codec: audioCodec, bitrate: AUDIO_IN_VIDEO_BITRATE, numberOfChannels: 1, forceTranscode: true }
            : { discard: true },
          trim: { start: range.start, end: range.end },
        },
        onProgress,
      );
      if (data.byteLength <= STICKER_LIMITS.animatedMaxBytes) {
        return { kind: 'sticker-video', name: `${baseName}.mp4`, mimeType: 'video/mp4', data };
      }
      videoBps *= (STICKER_LIMITS.animatedMaxBytes / data.byteLength) * 0.85;
    }
    throw new StickerError('too-large', 'No se pudo dejar el video por debajo de 500 KB. Prueba un tramo más corto.');
  }
}

const openInput = (file: Blob) => new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });

async function convert(
  file: Blob,
  format: Mp4OutputFormat | OggOutputFormat,
  options: Omit<ConversionOptions, 'input' | 'output'>,
  onProgress?: ProgressFn,
): Promise<Uint8Array> {
  const input = openInput(file);
  try {
    const output = new Output({ format, target: new BufferTarget() });
    const conversion = await Conversion.init({ input, output, ...options, showWarnings: false });
    if (!conversion.isValid) {
      const reason = conversion.discardedTracks.map((t) => t.reason).join(', ');
      throw new StickerError('unsupported-file', `No se pudo convertir este archivo (${reason}).`);
    }
    if (onProgress) conversion.onProgress = (p) => onProgress(p);
    await conversion.execute();
    return new Uint8Array(output.target.buffer!);
  } finally {
    input.dispose();
  }
}
