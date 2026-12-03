// Uso: npm run set-author -- "Tu Nombre" [usuario-github]
// Reemplaza el creador en todos los archivos donde aparece.
import { readFileSync, writeFileSync } from 'node:fs';

const [name, user] = process.argv.slice(2);
if (!name) {
  console.error('Uso: npm run set-author -- "Tu Nombre" [usuario-github]');
  process.exit(1);
}

const files = [
  'LICENSE',
  'README.md',
  'package.json',
  'src/config/app-info.ts',
  'src-tauri/Cargo.toml',
  'src-tauri/tauri.conf.json',
];

for (const file of files) {
  const before = readFileSync(file, 'utf8');
  let after = before.replaceAll('TU_NOMBRE', name);
  if (user) after = after.replaceAll('TU_USUARIO', user);
  if (after !== before) {
    writeFileSync(file, after);
    console.log(`✓ ${file}`);
  }
}
