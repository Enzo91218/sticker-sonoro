import { isTauri } from '@tauri-apps/api/core';
import type { OutgoingSticker, WhatsAppGateway, WhatsAppGroup, WhatsAppStatus } from '../application/ports';

/** Habla con el módulo nativo (Rust) que conecta con WhatsApp. */
export class TauriWhatsAppGateway implements WhatsAppGateway {
  private readonly core = import('@tauri-apps/api/core');

  async status() {
    return (await this.core).invoke<WhatsAppStatus>('wa_status');
  }

  onStatus(listener: (status: WhatsAppStatus) => void) {
    void import('@tauri-apps/api/event').then(({ listen }) => listen<WhatsAppStatus>('wa-status', (e) => listener(e.payload)));
  }

  async connect() {
    return (await this.core).invoke<WhatsAppStatus>('wa_connect');
  }

  async logout() {
    await (await this.core).invoke('wa_logout');
  }

  async pairWithCode(phone: string) {
    return (await this.core).invoke<string>('wa_pair_code', { phone });
  }

  async groups() {
    return (await this.core).invoke<WhatsAppGroup[]>('wa_groups');
  }

  async send(s: OutgoingSticker) {
    await (await this.core).invoke('wa_send_sticker', {
      request: {
        to: s.to,
        sticker: Array.from(s.sticker),
        animated: s.animated,
        width: s.width,
        height: s.height,
        audio: Array.from(s.audio),
        audioSeconds: s.audioSeconds,
      },
    });
  }
}

/** En el navegador no hay cliente nativo: la opción aparece deshabilitada. */
export class UnavailableWhatsAppGateway implements WhatsAppGateway {
  async status(): Promise<WhatsAppStatus> {
    return { state: 'unavailable' };
  }
  onStatus() {}
  async connect(): Promise<WhatsAppStatus> {
    return { state: 'unavailable' };
  }
  async logout() {}
  async pairWithCode(): Promise<string> {
    throw new Error('Solo en la app de Windows o Android.');
  }
  async groups() {
    return [];
  }
  async send(): Promise<void> {
    throw new Error('El envío por WhatsApp solo funciona en la app de Windows o Android.');
  }
}

export const createWhatsAppGateway = (): WhatsAppGateway =>
  isTauri() ? new TauriWhatsAppGateway() : new UnavailableWhatsAppGateway();
