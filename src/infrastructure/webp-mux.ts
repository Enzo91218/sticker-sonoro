/**
 * Arma archivos WebP (estáticos o animados) a partir de imágenes WebP de un solo
 * cuadro (las que produce `canvas.toBlob('image/webp')`). Agrega además el bloque
 * EXIF que WhatsApp usa para el nombre y autor del paquete de stickers.
 *
 * Formato: https://developers.google.com/speed/webp/docs/riff_container
 */

export interface StickerPackInfo {
  packName: string;
  publisher: string;
  emojis?: string[];
}

interface Chunk {
  fourcc: string;
  data: Uint8Array;
}

interface FrameImage {
  /** Chunks ALPH (opcional) y VP8 / VP8L. */
  chunks: Chunk[];
  hasAlpha: boolean;
}

const enc = new TextEncoder();

/** Separa un WebP de un cuadro en sus chunks de imagen. */
export function parseSingleFrame(webp: Uint8Array): FrameImage {
  const view = new DataView(webp.buffer, webp.byteOffset, webp.byteLength);
  if (ascii(webp, 0) !== 'RIFF' || ascii(webp, 8) !== 'WEBP') throw new Error('No es un WebP válido');
  const chunks: Chunk[] = [];
  let hasAlpha = false;
  for (let i = 12; i + 8 <= webp.length; ) {
    const fourcc = ascii(webp, i);
    const size = view.getUint32(i + 4, true);
    const data = webp.subarray(i + 8, i + 8 + size);
    if (fourcc === 'ALPH') hasAlpha = true;
    if (fourcc === 'VP8L') hasAlpha ||= (data[4] & 0x10) !== 0; // bit alpha_is_used
    if (fourcc === 'ALPH' || fourcc === 'VP8 ' || fourcc === 'VP8L') chunks.push({ fourcc, data });
    i += 8 + size + (size & 1);
  }
  if (!chunks.some((c) => c.fourcc !== 'ALPH')) throw new Error('El WebP no tiene datos de imagen');
  return { chunks, hasAlpha };
}

export function buildStaticWebp(frame: Uint8Array, width: number, height: number, pack: StickerPackInfo): Uint8Array {
  const image = parseSingleFrame(frame);
  return riff([
    vp8x({ width, height, alpha: image.hasAlpha, animated: false }),
    ...image.chunks,
    exifChunk(pack),
  ]);
}

export function buildAnimatedWebp(
  frames: Uint8Array[],
  /** Una duración para todos los cuadros, o una por cuadro. */
  frameDurationMs: number | readonly number[],
  width: number,
  height: number,
  pack: StickerPackInfo,
): Uint8Array {
  const images = frames.map(parseSingleFrame);
  const alpha = images.some((f) => f.hasAlpha);
  const anim = new Uint8Array(6); // fondo transparente, loop infinito (0)
  return riff([
    vp8x({ width, height, alpha, animated: true }),
    { fourcc: 'ANIM', data: anim },
    ...images.map((img, i) =>
      anmf(img, typeof frameDurationMs === 'number' ? frameDurationMs : frameDurationMs[i], width, height),
    ),
    exifChunk(pack),
  ]);
}

function vp8x(o: { width: number; height: number; alpha: boolean; animated: boolean }): Chunk {
  const data = new Uint8Array(10);
  data[0] = 0x08 /* EXIF */ | (o.alpha ? 0x10 : 0) | (o.animated ? 0x02 : 0);
  put24(data, 4, o.width - 1);
  put24(data, 7, o.height - 1);
  return { fourcc: 'VP8X', data };
}

function anmf(img: FrameImage, durationMs: number, width: number, height: number): Chunk {
  const header = new Uint8Array(16);
  // x/2 = 0, y/2 = 0
  put24(header, 6, width - 1);
  put24(header, 9, height - 1);
  put24(header, 12, Math.min(durationMs, 0xffffff));
  header[15] = 0x02; // sin mezclar con el cuadro anterior, sin limpiar
  return { fourcc: 'ANMF', data: concat([header, ...img.chunks.map(serializeChunk)]) };
}

/** EXIF mínimo con el JSON de paquete que leen WhatsApp y los bots de stickers. */
function exifChunk(pack: StickerPackInfo): Chunk {
  const json = enc.encode(
    JSON.stringify({
      'sticker-pack-id': `sticker-sonoro-${pack.publisher}`.toLowerCase().replace(/[^a-z0-9-]/g, '-'),
      'sticker-pack-name': pack.packName,
      'sticker-pack-publisher': pack.publisher,
      emojis: pack.emojis ?? ['🔊'],
    }),
  );
  // TIFF little-endian, 1 entrada IFD: tag 0x5741, tipo UNDEFINED, apunta al JSON.
  const head = new Uint8Array([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0, 0, 0, 0, 0x16, 0x00,
    0x00, 0x00,
  ]);
  new DataView(head.buffer).setUint32(14, json.length, true);
  return { fourcc: 'EXIF', data: concat([head, json]) };
}

function riff(chunks: Chunk[]): Uint8Array {
  const body = concat(chunks.map(serializeChunk));
  const out = new Uint8Array(12 + body.length);
  out.set(enc.encode('RIFF'), 0);
  new DataView(out.buffer).setUint32(4, 4 + body.length, true);
  out.set(enc.encode('WEBP'), 8);
  out.set(body, 12);
  return out;
}

function serializeChunk({ fourcc, data }: Chunk): Uint8Array {
  const out = new Uint8Array(8 + data.length + (data.length & 1));
  out.set(enc.encode(fourcc), 0);
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function put24(buf: Uint8Array, offset: number, value: number) {
  buf[offset] = value & 0xff;
  buf[offset + 1] = (value >> 8) & 0xff;
  buf[offset + 2] = (value >> 16) & 0xff;
}

const ascii = (buf: Uint8Array, offset: number) => String.fromCharCode(...buf.subarray(offset, offset + 4));
