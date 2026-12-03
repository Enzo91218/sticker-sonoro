import { isTauri } from '@tauri-apps/api/core';
import type { FileExporter } from '../application/ports';
import type { OutputFile } from '../domain/sticker';

/** App nativa (Windows / Android): diálogo "Guardar como" del sistema. */
export class TauriFileExporter implements FileExporter {
  async save(file: OutputFile): Promise<string | null> {
    const [{ save }, { writeFile }] = await Promise.all([
      import('@tauri-apps/plugin-dialog'),
      import('@tauri-apps/plugin-fs'),
    ]);
    const ext = file.name.split('.').pop()!;
    const path = await save({ defaultPath: file.name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (!path) return null;
    await writeFile(path, file.data);
    return path;
  }
}

/** Navegador (para probar con `npm run dev`): descarga normal. */
export class BrowserFileExporter implements FileExporter {
  async save(file: OutputFile): Promise<string> {
    const url = URL.createObjectURL(new Blob([file.data as BlobPart], { type: file.mimeType }));
    const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return file.name;
  }
}

export const createFileExporter = (): FileExporter =>
  isTauri() ? new TauriFileExporter() : new BrowserFileExporter();
