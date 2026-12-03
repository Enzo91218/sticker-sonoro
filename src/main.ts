import './presentation/styles.css';
import { CreateSticker } from './application/create-sticker';
import { SendSticker } from './application/send-sticker';
import { APP_INFO } from './config/app-info';
import { CanvasWebpEncoder } from './infrastructure/canvas-webp-encoder';
import { createFileExporter } from './infrastructure/exporters';
import { GifStickerEncoder } from './infrastructure/gif-sticker-encoder';
import { MediabunnyProcessor } from './infrastructure/mediabunny-processor';
import { createWhatsAppGateway } from './infrastructure/whatsapp-gateway';
import { App } from './presentation/app';
import { WhatsAppPanel } from './presentation/whatsapp-panel';

// Raíz de composición: el único lugar donde se conectan las capas.
const pack = { packName: APP_INFO.name, publisher: APP_INFO.author };
const images = new CanvasWebpEncoder(pack);
const media = new MediabunnyProcessor(pack);
const gifs = new GifStickerEncoder(pack);
const gateway = createWhatsAppGateway();

let panel: WhatsAppPanel | undefined;
const app = new App({
  createSticker: new CreateSticker(images, media, gifs),
  media,
  exporter: createFileExporter(),
  onInputChange: () => panel?.refresh(),
});

panel = new WhatsAppPanel(document.getElementById('wa-body')!, {
  gateway,
  sendSticker: new SendSticker(images, media, gifs, gateway),
  getInput: () => app.getSendInput(),
});

app.mount();
void panel.mount();
