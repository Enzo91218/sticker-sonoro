import type { CreateSticker } from '../application/create-sticker';
import type { FileExporter, Fit, MediaProcessor } from '../application/ports';
import type { SendInput } from '../application/send-sticker';
import { APP_INFO } from '../config/app-info';
import { StickerError } from '../domain/errors';
import { STICKER_LIMITS } from '../domain/limits';
import type { OutputFile, StickerBundle, StickerMode } from '../domain/sticker';
import { formatSize } from './format';
import { Trimmer } from './trimmer';

interface Deps {
  createSticker: CreateSticker;
  media: MediaProcessor;
  exporter: FileExporter;
  /** Avisa cuando cambian los archivos o el modo (para el panel de WhatsApp). */
  onInputChange?: () => void;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const isGif = (file: File) => file.type === 'image/gif' || /\.gif$/i.test(file.name);

/** Controlador de la pantalla. Solo traduce eventos de la UI a casos de uso. */
export class App {
  private mode: StickerMode = 'image-audio';
  private visualFile: File | null = null;
  private audioFile: File | null = null;
  private busy = false;
  private urls: string[] = [];
  private resultUrls: string[] = [];

  private visualImg = $<HTMLImageElement>('visual-img');
  private visualVideo = $<HTMLVideoElement>('visual-video');
  private audioEl = $<HTMLAudioElement>('audio-el');
  private videoTrim = new Trimmer($('video-trim'), this.visualVideo);
  private audioTrim = new Trimmer($('audio-trim'), this.audioEl);
  private createBtn = $<HTMLButtonElement>('create');

  constructor(private readonly deps: Deps) {}

  mount() {
    $('credits').innerHTML = `${APP_INFO.name} v${APP_INFO.version} · Creado por <b></b>`;
    $('credits').querySelector('b')!.textContent = APP_INFO.author;

    document.querySelectorAll<HTMLButtonElement>('.modes [data-mode]').forEach((btn) =>
      btn.addEventListener('click', () => this.setMode(btn.dataset.mode as StickerMode)),
    );
    this.setupDrop($('visual-drop'), $('visual-input'), (f) => this.setVisual(f));
    this.setupDrop($('audio-drop'), $('audio-input'), (f) => this.setAudio(f));
    this.createBtn.addEventListener('click', () => this.create());
    this.setMode('image-audio');
  }

  /** Lo elegido en los pasos 1 y 2, listo para enviar, o `null` si falta algo. */
  getSendInput(): Omit<SendInput, 'to'> | null {
    if (!this.visualFile) return null;
    if (this.mode !== 'video-own-audio' && !this.audioFile) return null;
    const visual = this.isVideoMode
      ? { file: this.visualFile, start: this.videoTrim.start, end: this.videoTrim.end }
      : { file: this.visualFile, start: 0, end: 0 };
    const audio = this.audioFile && { file: this.audioFile, start: this.audioTrim.start, end: this.audioTrim.end };
    return { mode: this.mode, visual, audio: this.mode === 'video-own-audio' ? null : audio, fit: this.fit };
  }

  private get isVideoMode() {
    return this.mode === 'video-own-audio' || this.mode === 'video-custom-audio';
  }

  private get audioMax() {
    return this.isVideoMode ? STICKER_LIMITS.videoMaxSeconds : STICKER_LIMITS.imageAudioMaxSeconds;
  }

  /** Si el archivo sirve para el paso 1 del modo actual. */
  private accepts(file: File) {
    if (this.isVideoMode) return file.type.startsWith('video/') || /\.(mp4|mov|webm|mkv|3gp)$/i.test(file.name);
    if (this.mode === 'gif-audio') return isGif(file);
    return file.type.startsWith('image/');
  }

  private get fit(): Fit {
    return (document.querySelector<HTMLInputElement>('input[name="fit"]:checked')?.value as Fit) ?? 'cover';
  }

  private setMode(mode: StickerMode) {
    this.mode = mode;
    document.querySelectorAll<HTMLButtonElement>('.modes [data-mode]').forEach((b) =>
      b.setAttribute('aria-selected', String(b.dataset.mode === mode)),
    );
    const text = {
      video: ['Elige el video', 'Toca o arrastra un video', 'video/*'],
      gif: ['Elige el GIF', 'Toca o arrastra un GIF animado', 'image/gif,.gif'],
      image: ['Elige la imagen', 'Toca o arrastra una imagen', 'image/*'],
    }[this.isVideoMode ? 'video' : mode === 'gif-audio' ? 'gif' : 'image'];
    $('visual-title').textContent = text[0];
    $('visual-hint').textContent = text[1];
    $<HTMLInputElement>('visual-input').accept = text[2];
    $('audio-card').hidden = mode === 'video-own-audio';

    if (this.visualFile && !this.accepts(this.visualFile)) this.clearVisual();
    else if (this.visualFile && !this.isVideoMode) this.videoTrim.hide();
    else if (this.visualFile && this.isVideoMode) void this.configureTrim(this.visualFile, this.videoTrim, STICKER_LIMITS.videoMaxSeconds);
    if (this.audioFile) void this.configureTrim(this.audioFile, this.audioTrim, this.audioMax);
    this.hideResult();
    this.refresh();
  }

  private async setVisual(file: File) {
    // Un GIF en "Imagen + audio" quedaría quieto: pasa solo al modo GIF.
    if (this.mode === 'image-audio' && isGif(file)) this.setMode('gif-audio');
    if (!this.accepts(file)) {
      const what = this.isVideoMode ? 'un archivo de video' : this.mode === 'gif-audio' ? 'un GIF' : 'un archivo de imagen';
      return this.showError(`Elige ${what}.`);
    }
    this.clearVisual();
    this.visualFile = file;
    const url = this.track(URL.createObjectURL(file));
    const preview = $('visual-drop').querySelector<HTMLElement>('.preview')!;
    $('visual-drop').querySelector<HTMLElement>('.drop-empty')!.hidden = true;
    preview.hidden = false;
    if (this.isVideoMode) {
      this.visualVideo.src = url;
      this.visualVideo.hidden = false;
      void this.visualVideo.play().catch(() => {});
      await this.configureTrim(file, this.videoTrim, STICKER_LIMITS.videoMaxSeconds);
    } else {
      this.visualImg.src = url;
      this.visualImg.hidden = false;
    }
    this.refresh();
  }

  private async setAudio(file: File) {
    this.audioFile = file;
    this.audioEl.src = this.track(URL.createObjectURL(file));
    const name = $('audio-drop').querySelector<HTMLElement>('.file-name')!;
    $('audio-drop').querySelector<HTMLElement>('.drop-empty')!.hidden = true;
    name.hidden = false;
    name.textContent = `♪ ${file.name}`;
    await this.configureTrim(file, this.audioTrim, this.audioMax);
    this.refresh();
  }

  private async configureTrim(file: File, trimmer: Trimmer, max: number) {
    try {
      const info = await this.deps.media.probe(file);
      if (!info.hasAudio && trimmer === this.audioTrim) throw new StickerError('no-audio-track', 'Ese archivo no tiene sonido.');
      if (!info.hasAudio && this.mode === 'video-own-audio') {
        this.showError('Ese video no tiene sonido. Elige "Video + otro audio" para ponerle uno.');
      }
      trimmer.configure(info.duration, max);
      this.hideError();
    } catch (e) {
      trimmer.hide();
      this.showError(e);
    }
  }

  private clearVisual() {
    this.visualFile = null;
    this.visualVideo.pause();
    this.visualVideo.removeAttribute('src');
    this.visualVideo.hidden = true;
    this.visualImg.hidden = true;
    $('visual-drop').querySelector<HTMLElement>('.preview')!.hidden = true;
    $('visual-drop').querySelector<HTMLElement>('.drop-empty')!.hidden = false;
    $<HTMLInputElement>('visual-input').value = '';
    this.videoTrim.hide();
  }

  private refresh() {
    $('video-trim').hidden ||= !this.isVideoMode;
    const needsAudio = this.mode !== 'video-own-audio';
    this.createBtn.disabled = this.busy || !this.visualFile || (needsAudio && !this.audioFile);
    this.deps.onInputChange?.();
  }

  private async create() {
    if (!this.visualFile) return;
    this.busy = true;
    this.refresh();
    this.hideError();
    this.hideResult();
    this.visualVideo.pause();
    this.audioEl.pause();
    const bar = $('progress');
    const setProgress = (p: number) => ((bar.firstElementChild as HTMLElement).style.width = `${Math.round(p * 100)}%`);
    bar.hidden = false;
    setProgress(0);
    this.createBtn.textContent = 'Creando…';

    try {
      const { createSticker } = this.deps;
      const video = { file: this.visualFile, start: this.videoTrim.start, end: this.videoTrim.end };
      const audio = this.audioFile && { file: this.audioFile, start: this.audioTrim.start, end: this.audioTrim.end };
      let bundle: StickerBundle;
      if (this.mode === 'image-audio') bundle = await createSticker.fromImage(this.visualFile, audio!, this.fit, setProgress);
      else if (this.mode === 'gif-audio') bundle = await createSticker.fromGif(this.visualFile, audio!, this.fit, setProgress);
      else if (this.mode === 'video-own-audio') bundle = await createSticker.fromVideo(video, this.fit, setProgress);
      else bundle = await createSticker.fromVideoWithAudio(video, audio!, this.fit, setProgress);
      setProgress(1);
      this.showResult(bundle);
    } catch (e) {
      console.error(e);
      this.showError(e);
    } finally {
      this.busy = false;
      bar.hidden = true;
      this.createBtn.textContent = 'Solo crear los archivos';
      this.refresh();
    }
  }

  private showResult(bundle: StickerBundle) {
    const preview = $('result-preview');
    const list = $('files');
    preview.replaceChildren();
    list.replaceChildren();
    for (const file of bundle.files) {
      const url = URL.createObjectURL(new Blob([file.data as BlobPart], { type: file.mimeType }));
      this.resultUrls.push(url);
      if (file.kind === 'sticker-image' || file.kind === 'sticker-animated') preview.append(Object.assign(new Image(), { src: url, alt: 'Sticker' }));
      if (file.kind === 'sticker-video') {
        preview.append(Object.assign(document.createElement('video'), { src: url, autoplay: true, loop: true, muted: true, playsInline: true }));
      }
      list.append(this.fileRow(file, url));
    }
    $('result').hidden = false;
    $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  private fileRow(file: OutputFile, url: string) {
    const li = document.createElement('li');
    const label = {
      'sticker-image': 'Sticker',
      'sticker-video': 'Sticker (video)',
      'sticker-animated': 'Sticker animado',
      audio: 'Audio',
    }[file.kind];
    li.innerHTML = `<div class="file-info"><b></b><span class="muted"></span></div><button class="secondary">Guardar</button>`;
    li.querySelector('b')!.textContent = label;
    li.querySelector('.muted')!.textContent = `${file.name} · ${formatSize(file.data.byteLength)}`;
    if (file.kind === 'audio') {
      li.querySelector('.file-info')!.append(Object.assign(document.createElement('audio'), { src: url, controls: true }));
    }
    const btn = li.querySelector('button')!;
    btn.addEventListener('click', async () => {
      try {
        const where = await this.deps.exporter.save(file);
        if (where) btn.textContent = 'Guardado ✓';
      } catch (e) {
        this.showError(e);
      }
    });
    return li;
  }

  private hideResult() {
    $('result').hidden = true;
    this.resultUrls.forEach(URL.revokeObjectURL);
    this.resultUrls = [];
  }

  private showError(e: unknown) {
    const el = $('error');
    el.textContent =
      typeof e === 'string' ? e : e instanceof StickerError ? e.message : `Algo salió mal: ${(e as Error)?.message ?? e}`;
    el.hidden = false;
  }

  private hideError() {
    $('error').hidden = true;
  }

  private track(url: string) {
    this.urls.push(url);
    if (this.urls.length > 6) URL.revokeObjectURL(this.urls.shift()!);
    return url;
  }

  private setupDrop(zone: HTMLElement, input: HTMLInputElement, onFile: (f: File) => void) {
    input.addEventListener('change', () => input.files?.[0] && onFile(input.files[0]));
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      zone.classList.add('over');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('over');
      const f = e.dataTransfer?.files[0];
      if (f) onFile(f);
    });
  }
}
