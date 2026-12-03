/** Las formas de crear un sticker con audio. */
export type StickerMode =
  /** Imagen + audio aparte (hasta 10 s). */
  | 'image-audio'
  /** GIF animado + audio aparte (hasta 10 s). */
  | 'gif-audio'
  /** Video con su propio sonido (hasta 10 s). */
  | 'video-own-audio'
  /** Video + otro audio (hasta 10 s). */
  | 'video-custom-audio';

export type OutputKind = 'sticker-image' | 'sticker-video' | 'sticker-animated' | 'audio';

/** Un archivo listo para guardar o enviar. */
export interface OutputFile {
  kind: OutputKind;
  name: string;
  mimeType: string;
  data: Uint8Array;
  /** Tamaño en píxeles (stickers). */
  width?: number;
  height?: number;
  /** Duración en segundos (audio). */
  seconds?: number;
}

/** Lo que produce cada caso de uso: los archivos que se cargan en WhatsApp. */
export interface StickerBundle {
  mode: StickerMode;
  files: OutputFile[];
}

/** Información básica de un archivo multimedia. */
export interface MediaInfo {
  duration: number;
  hasAudio: boolean;
  hasVideo: boolean;
}
