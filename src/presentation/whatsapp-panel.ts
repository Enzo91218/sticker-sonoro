import type { WhatsAppGateway, WhatsAppGroup, WhatsAppStatus } from '../application/ports';
import type { SendInput, SendSticker } from '../application/send-sticker';
import { StickerError } from '../domain/errors';

interface Deps {
  gateway: WhatsAppGateway;
  sendSticker: SendSticker;
  /** Lo que el usuario eligió en los pasos 1 y 2, o `null` si falta algo. */
  getInput: () => Omit<SendInput, 'to'> | null;
}

type Target = 'number' | 'group';
const STORAGE_KEY = 'sticker-sonoro:destino';
/** La app corre en el mismo teléfono que tiene WhatsApp (Android). */
const IS_PHONE = /Android|iPhone|iPad/i.test(navigator.userAgent);

/** Paso 3: conectar el WhatsApp secundario y enviar el sticker con audio. */
export class WhatsAppPanel {
  private status: WhatsAppStatus = { state: 'disconnected' };
  private target: Target = 'number';
  private number = '';
  private groupId = '';
  private groups: WhatsAppGroup[] = [];
  private sending = false;
  private pairPhone = '';
  private message: { text: string; ok: boolean } | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly deps: Deps,
  ) {
    const saved = readSaved();
    if (saved) Object.assign(this, saved);
  }

  async mount() {
    this.deps.gateway.onStatus((s) => this.setStatus(s));
    this.setStatus(await this.deps.gateway.status());
    // Si ya hay una sesión guardada, reconecta solo.
    if (this.status.state === 'disconnected') void this.connect(true);
  }

  /** Lo llama la app cuando cambian los archivos elegidos. */
  refresh() {
    this.render();
  }

  private setStatus(status: WhatsAppStatus) {
    this.status = status;
    if (status.state === 'connected' && this.target === 'group' && !this.groups.length) void this.loadGroups();
    this.render();
  }

  private async connect(silent = false) {
    try {
      this.setStatus(await this.deps.gateway.connect());
    } catch (e) {
      if (!silent) this.setStatus({ state: 'error', message: errorText(e) });
    }
  }

  private async loadGroups() {
    try {
      this.groups = await this.deps.gateway.groups();
      if (!this.groups.some((g) => g.id === this.groupId)) this.groupId = this.groups[0]?.id ?? '';
    } catch (e) {
      this.message = { text: errorText(e), ok: false };
    }
    this.render();
  }

  private async send() {
    const input = this.deps.getInput();
    const to = this.target === 'number' ? this.number : this.groupId;
    if (!input || !to) return;
    this.sending = true;
    this.message = { text: 'Preparando y enviando…', ok: true };
    this.render();
    try {
      await this.deps.sendSticker.execute({ ...input, to }, (p) => {
        this.message = { text: `Preparando y enviando… ${Math.round(p * 100)}%`, ok: true };
        this.renderMessage();
      });
      this.message = { text: '¡Enviado! Ábrelo en WhatsApp y toca el sticker para escucharlo.', ok: true };
      save({ target: this.target, number: this.number, groupId: this.groupId });
    } catch (e) {
      this.message = { text: errorText(e), ok: false };
    } finally {
      this.sending = false;
      this.render();
    }
  }

  private render() {
    const s = this.status;
    const r = this.root;
    switch (s.state) {
      case 'unavailable':
        r.innerHTML = `<p class="muted">Disponible en la app de Windows y Android (no en el navegador).</p>`;
        return;
      case 'connecting':
        r.innerHTML = `<p class="muted">Conectando…</p>`;
        return;
      case 'qr': {
        const phoneForm = `
          <label class="field"><span>Número de WhatsApp a vincular, con código de país</span>
            <div class="row"><input type="tel" class="wa-pair-phone" inputmode="tel" placeholder="Ej.: 5491112345678" autocomplete="off" />
            <button type="button" class="secondary wa-pair">Pedir código</button></div></label>`;
        const qr = `
          <div class="qr">${s.svg}</div>
          <ol class="small">
            <li>En el teléfono <b>secundario</b>, abre WhatsApp.</li>
            <li>Ve a <b>Ajustes → Dispositivos vinculados → Vincular un dispositivo</b>.</li>
            <li>Escanea este código.</li>
          </ol>`;
        // En el teléfono no se puede escanear el QR que muestra la propia pantalla:
        // ahí lo principal es vincular con el número.
        r.innerHTML = IS_PHONE
          ? `${phoneForm}
             <p class="muted small">Te va a llegar una notificación de WhatsApp para escribir el código que aparece aquí.</p>
             <details class="small"><summary>Vincular con QR desde otro teléfono</summary>${qr}</details>
             <p class="error small wa-pair-error" hidden></p>`
          : `${qr}
             <details class="small"><summary>¿No te deja escanear? Vincula con tu número</summary>${phoneForm}</details>
             <p class="error small wa-pair-error" hidden></p>`;
        this.bindPairCode();
        return;
      }
      case 'code':
        r.innerHTML = `
          <p class="pair-code"></p>
          <ol class="small">
            <li>En el teléfono <b>secundario</b>, toca la notificación de WhatsApp, o ve a <b>Ajustes → Dispositivos vinculados → Vincular un dispositivo</b>.</li>
            <li>Toca <b>Vincular con el número de teléfono</b>.</li>
            <li>Escribe este código (vence en unos 3 minutos).</li>
          </ol>`;
        r.querySelector('.pair-code')!.textContent = `${s.code.slice(0, 4)}-${s.code.slice(4)}`;
        return;
      case 'disconnected':
      case 'error':
        r.innerHTML = `
          ${s.state === 'error' ? `<p class="error"></p>` : ''}
          <button type="button" class="secondary wa-connect">${s.state === 'error' ? 'Reintentar' : 'Conectar WhatsApp'}</button>
          ${s.state === 'error' ? '<button type="button" class="link wa-reset">Borrar sesión y empezar de cero</button>' : ''}`;
        if (s.state === 'error') {
          r.querySelector('.error')!.textContent = s.message;
          r.querySelector('.wa-reset')!.addEventListener('click', async () => {
            await this.deps.gateway.logout();
            void this.connect();
          });
        }
        r.querySelector('.wa-connect')!.addEventListener('click', () => void this.connect());
        return;
      case 'connected':
        this.renderConnected(s.phone);
    }
  }

  private bindPairCode() {
    const input = this.root.querySelector<HTMLInputElement>('.wa-pair-phone')!;
    const btn = this.root.querySelector<HTMLButtonElement>('.wa-pair')!;
    const err = this.root.querySelector<HTMLElement>('.wa-pair-error')!;
    // El QR se renueva cada ~20 s y redibuja el panel: conserva lo escrito y el desplegable abierto.
    input.value = this.pairPhone;
    if (this.pairPhone && !IS_PHONE) this.root.querySelector('details')!.open = true;
    input.addEventListener('input', () => (this.pairPhone = input.value));
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      err.hidden = true;
      try {
        await this.deps.gateway.pairWithCode(input.value);
      } catch (e) {
        // El QR puede haberse redibujado mientras tanto: busca el párrafo de nuevo.
        const el = this.root.querySelector<HTMLElement>('.wa-pair-error');
        if (el) {
          el.textContent = errorText(e);
          el.hidden = false;
        }
        btn.disabled = false;
      }
    });
  }

  private renderConnected(phone: string) {
    const r = this.root;
    const ready = this.deps.getInput() !== null;
    const to = this.target === 'number' ? this.number.replace(/\D/g, '').length >= 8 : !!this.groupId;
    r.innerHTML = `
      <div class="wa-head">
        <span>Conectado como <b class="wa-phone"></b></span>
        <button type="button" class="link wa-logout">Desconectar</button>
      </div>
      <div class="seg" role="radiogroup" aria-label="Destino">
        <button type="button" data-target="number" aria-pressed="${this.target === 'number'}">A un número</button>
        <button type="button" data-target="group" aria-pressed="${this.target === 'group'}">A un grupo</button>
      </div>
      ${
        this.target === 'number'
          ? `<label class="field"><span>Número con código de país</span>
               <input type="tel" class="wa-number" inputmode="tel" placeholder="Ej.: 5491112345678" autocomplete="off" /></label>`
          : `<label class="field"><span>Grupo</span>
               <div class="row"><select class="wa-group"></select>
               <button type="button" class="ghost wa-reload" title="Actualizar lista">↻</button></div></label>`
      }
      <button type="button" class="primary wa-send" ${!ready || !to || this.sending ? 'disabled' : ''}>
        ${this.sending ? 'Enviando…' : 'Enviar sticker con audio'}
      </button>
      ${ready ? '' : '<p class="muted small">Primero elige los archivos en los pasos 1 y 2.</p>'}
      <p class="wa-msg small" hidden></p>`;

    r.querySelector('.wa-phone')!.textContent = phone ? `+${phone}` : 'tu número';
    r.querySelector('.wa-logout')!.addEventListener('click', async () => {
      await this.deps.gateway.logout();
      this.groups = [];
    });
    r.querySelectorAll<HTMLButtonElement>('[data-target]').forEach((b) =>
      b.addEventListener('click', () => {
        this.target = b.dataset.target as Target;
        if (this.target === 'group' && !this.groups.length) void this.loadGroups();
        this.render();
      }),
    );

    const number = r.querySelector<HTMLInputElement>('.wa-number');
    if (number) {
      number.value = this.number;
      number.addEventListener('input', () => {
        this.number = number.value;
        const btn = r.querySelector<HTMLButtonElement>('.wa-send')!;
        btn.disabled = !ready || this.sending || this.number.replace(/\D/g, '').length < 8;
      });
    }
    const select = r.querySelector<HTMLSelectElement>('.wa-group');
    if (select) {
      if (!this.groups.length) select.append(new Option('Cargando grupos…', ''));
      for (const g of this.groups) select.append(new Option(g.name, g.id, false, g.id === this.groupId));
      select.addEventListener('change', () => {
        this.groupId = select.value;
        this.render();
      });
      r.querySelector('.wa-reload')!.addEventListener('click', () => void this.loadGroups());
    }
    r.querySelector('.wa-send')!.addEventListener('click', () => void this.send());
    this.renderMessage();
  }

  private renderMessage() {
    const el = this.root.querySelector<HTMLElement>('.wa-msg');
    if (!el) return;
    el.hidden = !this.message;
    if (this.message) {
      el.textContent = this.message.text;
      el.className = `wa-msg small ${this.message.ok ? 'ok' : 'error'}`;
    }
  }
}

const errorText = (e: unknown) =>
  e instanceof StickerError ? e.message : typeof e === 'string' ? e : `Algo salió mal: ${(e as Error)?.message ?? e}`;

function readSaved(): { target: Target; number: string; groupId: string } | null {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function save(value: { target: Target; number: string; groupId: string }) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* sin almacenamiento: no pasa nada */
  }
}
