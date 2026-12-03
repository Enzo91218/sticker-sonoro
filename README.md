<p align="center">
  <img src="public/icon.svg" width="96" alt="Sticker Sonoro" />
</p>

<h1 align="center">Sticker Sonoro</h1>

<p align="center">
  Crea stickers con audio para WhatsApp en segundos, desde <b>Windows</b> o <b>Android</b>.<br/>
  Creado por <b>Enzoim1</b>.
</p>

---

## ¿Qué hace?

Eliges qué quieres y la app deja todo listo con los límites de WhatsApp:

| Modo | Pones | Obtienes |
| --- | --- | --- |
| **Imagen + audio** | una imagen (PNG, JPG, WebP) y un audio | sticker WebP 512×512 (≤ 100 KB) + audio recortado a **10 s** |
| **GIF + audio** | un GIF animado y un audio | sticker WebP **animado** 512×512 (≤ 500 KB, hasta 10 s de animación, con transparencia) + audio recortado a **10 s** |
| **Video con su sonido** | un video | sticker MP4 512×512 (≤ 500 KB) + su audio, recortados a **5 s** |
| **Video + otro audio** | un video y un audio | sticker MP4 sin sonido + el audio que elegiste, recortados a **5 s** |

- Eliges el tramo exacto con dos controles (inicio y duración) y lo puedes escuchar antes de crear.
- Encuadre a elección: **llenar el cuadro** (recorta bordes) o **mostrar todo**.
- Todo se procesa en tu dispositivo. No se sube nada a internet.

### Enviar con el audio ya incluido (experimental)

WhatsApp no guarda el audio dentro del archivo `.webp`: lo manda dentro del mensaje. El sticker va envuelto en `audioStickerMessage` y lleva el sonido en `StickerMessage.audioMessage` (Ogg Opus mono). Un sticker sin ese envoltorio llega mudo. Por eso la app puede **conectarse a WhatsApp como dispositivo vinculado** y enviar el sticker con el sonido ya puesto a un número o a un grupo. Después lo agregas a favoritos o lo reenvías desde tu teléfono.

1. En la app, paso 3: **Conectar WhatsApp** y escanea el QR desde *Ajustes → Dispositivos vinculados* del teléfono, o vincula escribiendo el código que te da la app (en Android es la opción principal).
2. Elige el destino (un número con código de país o un grupo) y toca **Enviar sticker con audio**.

> ⚠️ Usa [whatsapp-rust](https://github.com/oxidezap/whatsapp-rust), un cliente **no oficial**. Va contra las condiciones de WhatsApp y puede llevar a la suspensión de la cuenta: **usa un número secundario**. La sesión queda guardada solo en tu dispositivo (`whatsapp.db` en la carpeta de datos de la app) y se borra con **Desconectar**. Solo en la app de Windows/Android, no en el navegador.

### Cómo ponerlo en WhatsApp (sin conectar la app)

1. Guarda los dos archivos que genera la app.
2. En un chat, abre los stickers y toca **Crear**.
3. Elige el sticker que guardaste.
4. Toca el ícono de sonido y elige el archivo de audio.

> **Nota:** los stickers con audio están llegando a WhatsApp de a poco (noviembre de 2026) y Meta todavía no publicó el formato interno. Por eso la app genera los archivos que pide el creador de stickers de WhatsApp, en lugar de un formato propio. Los límites (10 s, 5 s, 512 px, 100 KB, 500 KB) están en un solo archivo, [`src/domain/limits.ts`](src/domain/limits.ts), por si WhatsApp los cambia.

## Descargas

Ve a **[Releases](https://github.com/Enzo91218/sticker-sonoro/releases/latest)**:

- **Windows:** `StickerSonoro-x.y.z-windows-instalador.exe` (recomendado) o `...-windows-portable.exe` (sin instalar).
- **Android:** `StickerSonoro-x.y.z-android-arm64.apk` (casi todos los teléfonos) o `...-android-arm32.apk` (teléfonos muy viejos). El APK está firmado: las versiones nuevas se instalan encima.
- `SHA256SUMS.txt` tiene la huella de cada archivo, para comprobar que nadie lo modificó (`Get-FileHash archivo` en Windows).

## Tecnologías (y por qué)

| Pieza | Elección | Motivo |
| --- | --- | --- |
| App nativa | [Tauri 2](https://tauri.app) | Un solo código para Windows y Android. Usa el WebView del sistema, así que el instalador pesa pocos MB (Electron pesa más de 80 MB). |
| Audio y video | [Mediabunny](https://mediabunny.dev) + WebCodecs | Usa los codificadores de hardware del propio dispositivo. Evita empaquetar FFmpeg (~80 MB) y es más rápido. |
| Imagen | Canvas → WebP | Ya viene en el WebView; cero dependencias. |
| GIF | `ImageDecoder` (WebCodecs) → WebP animado | Lee cada cuadro con sus tiempos y su transparencia, sin librerías. |
| Interfaz | TypeScript sin framework + Vite | Menos peso y menos dependencias que React o Vue para una sola pantalla. |

Salida: video H.264 (o VP9/AV1 si no hay H.264) y audio AAC en `.m4a` (u Opus en `.ogg` si el dispositivo no codifica AAC).

## Arquitectura

Arquitectura limpia: las dependencias apuntan hacia adentro y el dominio no conoce ni la interfaz ni Tauri.

```
src/
├── domain/            Reglas del negocio, sin dependencias
│   ├── limits.ts        Límites de WhatsApp
│   ├── time-range.ts    Tramo de tiempo siempre válido
│   ├── sticker.ts       Tipos: modos, archivos de salida
│   └── errors.ts
├── application/       Casos de uso
│   ├── ports.ts         Interfaces que necesita (codificador, procesador, exportador)
│   └── create-sticker.ts
├── infrastructure/    Implementaciones concretas de los puertos
│   ├── canvas-webp-encoder.ts
│   ├── gif-sticker-encoder.ts   GIF → WebP animado
│   ├── mediabunny-processor.ts
│   └── exporters.ts     Guardar archivo (Tauri o navegador)
├── presentation/      Interfaz
│   ├── app.ts, trimmer.ts, styles.css
├── config/app-info.ts
└── main.ts            Raíz de composición: conecta las capas
src-tauri/             Contenedor nativo (Rust): solo diálogo de guardar y escritura de archivos
tests/                 Pruebas del dominio (Vitest)
```

## Desarrollo

Necesitas [Node.js 22+](https://nodejs.org). Para compilar la app nativa también [Rust](https://rustup.rs) y, para Android, Android Studio (SDK + NDK). Guía: <https://tauri.app/start/prerequisites/>.

```bash
npm install
npm run dev          # interfaz en el navegador: http://localhost:1420
npm test             # pruebas
npm run tauri dev    # app de Windows en modo desarrollo
npm run tauri build  # instalador de Windows

npm run tauri android init                # una sola vez
npm run tauri android build -- --apk      # APK
```

No hace falta instalar nada de esto para publicar: GitHub Actions compila los dos.

> **Android en Windows:** `tauri android build` crea enlaces simbólicos, y Windows solo lo permite con el *Modo de programador* activado (Configuración → Privacidad y seguridad → Para programadores).

## Publicar en GitHub

```bash
git init
git add .
git commit -m "Primera versión"
gh repo create sticker-sonoro --public --source . --push
gh release create v1.0.1 instaladores/*   # publica los instaladores compilados y firmados en tu PC
```

También puedes compilar en GitHub desde *Actions → Release → Run workflow*: los instaladores quedan como *artifacts* de esa ejecución.

### Firma del APK (recomendado)

Sin configurar nada, el APK se firma con una clave temporal: se instala bien, pero cada versión nueva obliga a desinstalar la anterior. Para usar siempre tu clave:

```bash
keytool -genkeypair -v -keystore sticker-sonoro.jks -alias stickersonoro -keyalg RSA -keysize 2048 -validity 10000
```

Luego, en GitHub → *Settings → Secrets and variables → Actions*, crea:

| Secret | Valor |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | el archivo `.jks` en base64 (`base64 -w0 sticker-sonoro.jks`) |
| `ANDROID_KEYSTORE_PASSWORD` | contraseña del keystore |
| `ANDROID_KEY_ALIAS` | `stickersonoro` |
| `ANDROID_KEY_PASSWORD` | contraseña de la clave |

Guarda el `.jks` en un lugar seguro y **nunca** lo subas al repositorio (ya está en `.gitignore`).

## Cambiar el creador

```bash
npm run set-author -- "Tu Nombre" tu-usuario-github
```

## Licencia

[MIT](LICENSE) © 2026 Enzoim1
