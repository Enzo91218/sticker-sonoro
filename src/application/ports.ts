import type { MediaInfo, OutputFile } from '../domain/sticker';
import type { TimeRange } from '../domain/time-range';

/**
 * Puertos: lo que la aplicación necesita del mundo exterior.
 * Las implementaciones concretas viven en `infrastructure/`.
 */

export type ProgressFn = (fraction: number) => void;

/** `cover`: llena el cuadrado recortando bordes. `contain`: muestra todo, con bordes. */
export type Fit = 'cover' | 'contain';

export interface ImageStickerEncoder {
  /** Convierte una imagen en un sticker WebP cuadrado dentro del límite de peso. */
  encode(image: Blob, baseName: string, fit: Fit): Promise<OutputFile>;
}

export interface AnimatedImageEncoder {
  /** Convierte un GIF animado en un sticker WebP animado dentro del límite de peso. */
  encode(gif: Blob, baseName: string, fit: Fit, onProgress?: ProgressFn): Promise<OutputFile>;
}

export interface MediaProcessor {
  probe(file: Blob): Promise<MediaInfo>;
  /** Extrae y recorta el audio de un archivo (audio o video). */
  extractAudio(file: Blob, range: TimeRange, baseName: string, onProgress?: ProgressFn): Promise<OutputFile>;
  /** Igual que `extractAudio`, pero como nota de voz (Ogg Opus mono), el formato que pide WhatsApp. */
  extractVoiceNote(file: Blob, range: TimeRange, baseName: string, onProgress?: ProgressFn): Promise<OutputFile>;
  /** Recorta y escala un video a sticker MP4. `keepAudio` deja su sonido original. */
  makeVideoSticker(
    file: Blob,
    range: TimeRange,
    keepAudio: boolean,
    fit: Fit,
    baseName: string,
    onProgress?: ProgressFn,
  ): Promise<OutputFile>;
  /** Convierte un tramo de video en sticker WebP animado (≤ 500 KB), el formato que envía WhatsApp. */
  makeAnimatedSticker(file: Blob, range: TimeRange, fit: Fit, baseName: string, onProgress?: ProgressFn): Promise<OutputFile>;
}

export interface FileExporter {
  /** Guarda un archivo. Devuelve dónde quedó, o `null` si el usuario canceló. */
  save(file: OutputFile): Promise<string | null>;
}

export type WhatsAppStatus =
  | { state: 'unavailable' }
  | { state: 'disconnected' }
  | { state: 'connecting' }
  | { state: 'qr'; svg: string }
  | { state: 'code'; code: string }
  | { state: 'connected'; phone: string }
  | { state: 'error'; message: string };

export interface WhatsAppGroup {
  id: string;
  name: string;
}

export interface OutgoingSticker {
  /** Número con código de país o JID de grupo. */
  to: string;
  sticker: Uint8Array;
  animated: boolean;
  width: number;
  height: number;
  audio: Uint8Array;
  audioSeconds: number;
}

/** Conexión con WhatsApp como dispositivo vinculado (cliente no oficial). */
export interface WhatsAppGateway {
  status(): Promise<WhatsAppStatus>;
  onStatus(listener: (status: WhatsAppStatus) => void): void;
  connect(): Promise<WhatsAppStatus>;
  logout(): Promise<void>;
  /** Alternativa al QR: devuelve un código de 8 caracteres para escribir en el teléfono. */
  pairWithCode(phone: string): Promise<string>;
  groups(): Promise<WhatsAppGroup[]>;
  send(sticker: OutgoingSticker): Promise<void>;
}
