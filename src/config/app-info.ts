import { version } from '../../package.json';

export const APP_INFO = {
  name: 'Sticker Sonoro',
  /** Sale de package.json: así siempre coincide con la versión del instalador. */
  version,
  author: 'Enzoim1',
  github: 'https://github.com/Enzo91218/sticker-sonoro',
} as const;
