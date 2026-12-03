import { STICKER_LIMITS } from '../domain/limits';
import { formatTime } from './format';

/** Control para elegir qué tramo del audio o video se usa. */
export class Trimmer {
  private duration = 0;
  private max = 0;
  private startInput: HTMLInputElement;
  private lengthInput: HTMLInputElement;
  private label: HTMLElement;
  private selection: HTMLElement;
  private playBtn: HTMLButtonElement;
  private stopAt: number | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly media: HTMLMediaElement,
  ) {
    root.innerHTML = `
      <div class="trim-head"><span>Tramo</span><span class="trim-label"></span></div>
      <div class="bar"><div class="sel"></div></div>
      <label class="range"><span>Inicio</span><input type="range" class="t-start" min="0" step="0.1" value="0" /></label>
      <label class="range"><span>Duración</span><input type="range" class="t-len" step="0.1" /></label>
      <button type="button" class="ghost t-play">▶ Escuchar tramo</button>`;
    this.startInput = root.querySelector('.t-start')!;
    this.lengthInput = root.querySelector('.t-len')!;
    this.label = root.querySelector('.trim-label')!;
    this.selection = root.querySelector('.sel')!;
    this.playBtn = root.querySelector('.t-play')!;

    this.startInput.addEventListener('input', () => this.render());
    this.lengthInput.addEventListener('input', () => this.render());
    this.playBtn.addEventListener('click', () => this.togglePreview());
    media.addEventListener('timeupdate', () => this.checkStop());
    media.addEventListener('pause', () => this.setPlaying(false));
  }

  get start(): number {
    return Number(this.startInput.value);
  }

  get end(): number {
    return Math.min(this.start + Number(this.lengthInput.value), this.duration);
  }

  /** Configura el control para un archivo nuevo o un límite nuevo. */
  configure(duration: number, maxSeconds: number) {
    this.duration = duration;
    this.max = maxSeconds;
    const longest = Math.min(maxSeconds, duration);
    this.lengthInput.min = String(Math.min(STICKER_LIMITS.minSeconds, longest));
    this.lengthInput.max = String(longest);
    this.lengthInput.value = String(longest);
    this.startInput.max = String(Math.max(0, duration - Math.min(STICKER_LIMITS.minSeconds, longest)));
    this.startInput.value = '0';
    this.root.hidden = false;
    this.render();
  }

  hide() {
    this.root.hidden = true;
    this.media.pause();
  }

  private render() {
    // Si el inicio deja poco espacio, achica la duración.
    const room = this.duration - this.start;
    if (Number(this.lengthInput.value) > room) this.lengthInput.value = String(room);
    const s = this.start;
    const e = this.end;
    this.label.textContent = `${formatTime(s)} – ${formatTime(e)} · ${(e - s).toFixed(1)} s de ${this.max} s`;
    this.selection.style.left = `${(s / this.duration) * 100}%`;
    this.selection.style.width = `${((e - s) / this.duration) * 100}%`;
  }

  private togglePreview() {
    if (!this.media.paused) return this.media.pause();
    this.media.muted = false;
    this.media.loop = false;
    this.media.currentTime = this.start;
    this.stopAt = this.end;
    void this.media.play();
    this.setPlaying(true);
    const tick = () => {
      if (this.stopAt === null) return;
      this.checkStop();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private checkStop() {
    if (this.stopAt !== null && this.media.currentTime >= this.stopAt) this.media.pause();
  }

  private setPlaying(playing: boolean) {
    if (!playing) this.stopAt = null;
    this.playBtn.textContent = playing ? '■ Detener' : '▶ Escuchar tramo';
  }
}
