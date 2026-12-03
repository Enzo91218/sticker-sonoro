import { StickerError } from '../domain/errors';
import { TimeRange } from '../domain/time-range';
import type { MediaProcessor } from './ports';

/** Un archivo y el tramo que el usuario eligió. */
export interface Segment {
  file: Blob;
  start: number;
  end: number;
}

/** Comprueba que el archivo tenga lo necesario y devuelve un tramo válido. */
export async function resolveRange(
  media: MediaProcessor,
  seg: Segment,
  max: number,
  needs: 'audio' | 'video' | 'both',
): Promise<TimeRange> {
  const info = await media.probe(seg.file);
  if ((needs === 'audio' || needs === 'both') && !info.hasAudio) {
    throw new StickerError('no-audio-track', 'Ese archivo no tiene sonido.');
  }
  if ((needs === 'video' || needs === 'both') && !info.hasVideo) {
    throw new StickerError('no-video-track', 'Ese archivo no es un video.');
  }
  return TimeRange.create(seg.start, seg.end, info.duration, max);
}

export const stickerBaseName = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `sticker-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
