//! Envío de stickers con audio usando un cliente NO oficial de WhatsApp Web
//! (whatsapp-rust). La app se vincula como "dispositivo vinculado" del número que
//! el usuario elija (se recomienda uno secundario) y manda el sticker desde ahí.
//!
//! El audio no va dentro del archivo .webp: viaja en el mensaje, en el campo
//! `StickerMessage.audioMessage` (campo 26 del protocolo), como nota de voz Opus.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::Mutex;
use whatsapp_rust::media::{self, AudioOptions};
use whatsapp_rust::prelude::*;
use whatsapp_rust::wacore::download::MediaType;

const STATUS_EVENT: &str = "wa-status";
const NO_NETWORK: &str = "No se pudo conectar con WhatsApp. Revisa que tengas internet y que tu red, \
antivirus o VPN no bloqueen WhatsApp Web (prueba con datos móviles u otra red).";

#[derive(Clone, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum WaStatus {
    Disconnected,
    Connecting,
    Qr { svg: String },
    /// Código de 8 caracteres para vincular escribiendo en el teléfono.
    Code { code: String },
    Connected { phone: String },
    Error { message: String },
}

#[derive(Default)]
pub struct WaState {
    inner: Mutex<Inner>,
}

struct Inner {
    status: WaStatus,
    client: Option<Arc<Client>>,
    handle: Option<BotHandle>,
}

impl Default for Inner {
    fn default() -> Self {
        Self { status: WaStatus::Disconnected, client: None, handle: None }
    }
}

#[derive(Serialize)]
pub struct GroupDto {
    id: String,
    name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendStickerRequest {
    /// Número con código de país (solo dígitos) o JID completo (grupos: ...@g.us).
    to: String,
    sticker: Vec<u8>,
    animated: bool,
    width: u32,
    height: u32,
    /// Audio Ogg/Opus mono (formato nota de voz).
    audio: Vec<u8>,
    audio_seconds: u32,
}

async fn set_status(app: &AppHandle, status: WaStatus) {
    let state = app.state::<WaState>();
    state.inner.lock().await.status = status.clone();
    let _ = app.emit(STATUS_EVENT, status);
}

fn qr_svg(code: &str) -> String {
    match qrcode::QrCode::new(code.as_bytes()) {
        Ok(qr) => qr
            .render::<qrcode::render::svg::Color>()
            .min_dimensions(260, 260)
            .quiet_zone(true)
            .build(),
        Err(_) => String::new(),
    }
}

fn phone_of(client: &Client) -> String {
    client
        .pn()
        .map(|jid| jid.to_string().split(['@', ':']).next().unwrap_or_default().to_string())
        .unwrap_or_default()
}

async fn on_event(app: AppHandle, event: Arc<Event>, client: Arc<Client>) {
    let status = match &*event {
        Event::PairingQrCode(qr) => {
            // Si el usuario ya pidió un código, no lo tapes con el QR nuevo.
            if matches!(app.state::<WaState>().inner.lock().await.status, WaStatus::Code { .. }) {
                return;
            }
            WaStatus::Qr { svg: qr_svg(&qr.code) }
        }
        Event::PairingCode(p) => WaStatus::Code { code: p.code.clone() },
        Event::PairSuccess(_) => WaStatus::Connecting,
        Event::ConnectFailure(f) => {
            log::warn!("ConnectFailure: {:?} {:?}", f.reason, f.message);
            WaStatus::Error { message: format!("WhatsApp rechazó la conexión ({:?}).", f.reason) }
        }
        Event::StreamError(e) => {
            log::warn!("StreamError: {}", e.code);
            return;
        }
        Event::Connected(_) => WaStatus::Connected { phone: phone_of(&client) },
        Event::LoggedOut(_) => {
            reset_session(&app).await;
            WaStatus::Disconnected
        }
        Event::PairingQrCodesExhausted(_) => {
            WaStatus::Error { message: "El código QR venció. Vuelve a conectar.".into() }
        }
        Event::PairError(e) => {
            log::warn!("PairError: {}", e.error);
            // La sesión a medias no sirve: se descarta para que el próximo intento empiece limpio.
            reset_session(&app).await;
            WaStatus::Error { message: format!("No se pudo vincular ({}). Inténtalo otra vez.", e.error) }
        }
        Event::TemporaryBan(_) => WaStatus::Error {
            message: "WhatsApp bloqueó temporalmente este número.".into(),
        },
        Event::ClientOutdated(_) => WaStatus::Error {
            message: "WhatsApp rechazó la versión del cliente. Hay que actualizar la app.".into(),
        },
        _ => return,
    };
    set_status(&app, status).await;
}

/// Suelta el cliente y borra la sesión guardada.
async fn reset_session(app: &AppHandle) {
    {
        let state = app.state::<WaState>();
        let mut inner = state.inner.lock().await;
        inner.client = None;
        inner.handle = None;
    }
    remove_db(app);
}

fn remove_db(app: &AppHandle) {
    if let Ok(path) = db_path(app) {
        for suffix in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(format!("{path}{suffix}"));
        }
    }
}

/// Pide un código de 8 caracteres para vincular escribiéndolo en el teléfono,
/// como alternativa al QR.
#[tauri::command]
pub async fn wa_pair_code(app: AppHandle, state: State<'_, WaState>, phone: String) -> Result<String, String> {
    let digits: String = phone.chars().filter(char::is_ascii_digit).collect();
    if digits.len() < 8 {
        return Err("Escribe el número secundario con código de país, por ejemplo 5491112345678.".into());
    }
    if state.inner.lock().await.client.is_none() {
        wa_connect(app.clone(), state.clone()).await?;
    }
    let client = state.inner.lock().await.client.clone().ok_or("No se pudo conectar.")?;
    // El socket tarda unos segundos en abrirse (o se está reconectando): espera a que esté listo
    // antes de pedir el código, y reintenta si se cortó justo en ese momento.
    let mut attempt = 0;
    let code = loop {
        attempt += 1;
        if client.wait_for_socket_ready(std::time::Duration::from_secs(25)).await.is_err() {
            return Err(NO_NETWORK.into());
        }
        let options = whatsapp_rust::pair_code::PairCodeOptions { phone_number: digits.clone(), ..Default::default() };
        match client.pair_with_code(options).await {
            Ok(code) => break code,
            Err(e) if attempt < 3 && e.to_string().contains("not connected") => {
                log::warn!("pair_with_code sin conexión, reintento {attempt}");
                tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            }
            Err(e) => {
                log::warn!("pair_with_code: {e:?}");
                return Err(format!("No se pudo pedir el código: {e}"));
            }
        }
    };
    set_status(&app, WaStatus::Code { code: code.clone() }).await;
    Ok(code)
}

fn db_path(app: &AppHandle) -> Result<String, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("whatsapp.db").to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn wa_status(state: State<'_, WaState>) -> Result<WaStatus, String> {
    Ok(state.inner.lock().await.status.clone())
}

/// Conecta (o reconecta con la sesión guardada). Si no hay sesión, emite un QR.
#[tauri::command]
pub async fn wa_connect(app: AppHandle, state: State<'_, WaState>) -> Result<WaStatus, String> {
    {
        let inner = state.inner.lock().await;
        if inner.client.is_some() {
            return Ok(inner.status.clone());
        }
    }
    set_status(&app, WaStatus::Connecting).await;

    let backend = SqliteStore::open(&db_path(&app)?).await.map_err(|e| e.to_string())?;
    let handler_app = app.clone();
    let bot = Bot::builder()
        .with_backend(backend)
        .on_event(move |event, client| on_event(handler_app.clone(), event, client))
        .build()
        .await
        .map_err(|e| e.to_string())?;

    let client = bot.client();
    let handle = bot.spawn();
    {
        let mut inner = state.inner.lock().await;
        inner.client = Some(client.clone());
        inner.handle = Some(handle);
    }

    // Si en 30 s no se abre la conexión (red que bloquea WhatsApp, antivirus, VPN, sin internet),
    // avisa en vez de quedarse en "Conectando…" para siempre.
    let watch_app = app.clone();
    tauri::async_runtime::spawn(async move {
        if client.wait_for_socket_ready(std::time::Duration::from_secs(30)).await.is_ok() {
            return;
        }
        let state = watch_app.state::<WaState>();
        {
            let mut inner = state.inner.lock().await;
            let same = inner.client.as_ref().is_some_and(|c| Arc::ptr_eq(c, &client));
            if !same || !matches!(inner.status, WaStatus::Connecting) {
                return;
            }
            inner.client = None;
            inner.handle = None;
        }
        log::warn!("sin conexión con WhatsApp después de 30 s");
        set_status(&watch_app, WaStatus::Error { message: NO_NETWORK.into() }).await;
    });

    Ok(state.inner.lock().await.status.clone())
}

/// Cierra la sesión y desvincula el dispositivo del teléfono.
#[tauri::command]
pub async fn wa_logout(app: AppHandle, state: State<'_, WaState>) -> Result<(), String> {
    let client = {
        let mut inner = state.inner.lock().await;
        inner.handle = None;
        inner.client.take()
    };
    if let Some(client) = client {
        let _ = client.logout().await;
    }
    remove_db(&app);
    set_status(&app, WaStatus::Disconnected).await;
    Ok(())
}

async fn connected_client(state: &State<'_, WaState>) -> Result<Arc<Client>, String> {
    let inner = state.inner.lock().await;
    match (&inner.status, &inner.client) {
        (WaStatus::Connected { .. }, Some(client)) => Ok(client.clone()),
        _ => Err("Primero conecta tu WhatsApp.".into()),
    }
}

#[tauri::command]
pub async fn wa_groups(state: State<'_, WaState>) -> Result<Vec<GroupDto>, String> {
    let client = connected_client(&state).await?;
    let groups = client.groups().list_participating().await.map_err(|e| e.to_string())?;
    let mut list: Vec<GroupDto> = groups
        .into_iter()
        .map(|g| GroupDto {
            id: g.id.to_string(),
            name: g.subject.unwrap_or_else(|| "Grupo sin nombre".into()),
        })
        .collect();
    list.sort_by_key(|g| g.name.to_lowercase());
    Ok(list)
}

fn parse_destination(to: &str) -> Result<Jid, String> {
    let to = to.trim();
    if to.contains('@') {
        return to.parse().map_err(|_| "Destino inválido.".to_string());
    }
    let digits: String = to.chars().filter(char::is_ascii_digit).collect();
    if digits.len() < 8 {
        return Err("Escribe el número con código de país, por ejemplo 5491112345678.".into());
    }
    format!("{digits}@s.whatsapp.net").parse().map_err(|_| "Número inválido.".to_string())
}

#[tauri::command]
pub async fn wa_send_sticker(
    state: State<'_, WaState>,
    request: SendStickerRequest,
) -> Result<(), String> {
    let client = connected_client(&state).await?;
    let to = parse_destination(&request.to)?;

    let sticker_upload = client
        .upload(request.sticker, MediaType::Sticker, Default::default())
        .await
        .map_err(|e| format!("No se pudo subir el sticker: {e}"))?;
    let audio_upload = client
        .upload(request.audio, MediaType::Audio, Default::default())
        .await
        .map_err(|e| format!("No se pudo subir el audio: {e}"))?;

    // Audio Ogg/Opus mono, como lo mandan los clientes que ya envían stickers con sonido
    // (no como nota de voz: ptt = false).
    let mut audio_options = AudioOptions::default();
    audio_options.ptt = Some(false);
    audio_options.duration_seconds = Some(request.audio_seconds.clamp(1, 10));
    let mut audio = media::audio_message(audio_upload, audio_options)
        .audio_message
        .into_option()
        .ok_or("No se pudo preparar el audio.")?;
    audio.mimetype = Some("audio/ogg; codecs=opus".into());
    audio.ptt = Some(false);
    audio.seconds = Some(request.audio_seconds.clamp(1, 10));

    let mut sticker = wa::message::StickerMessage::default();
    sticker.url = Some(sticker_upload.url);
    sticker.direct_path = Some(sticker_upload.direct_path);
    sticker.media_key = Some(sticker_upload.media_key.to_vec());
    sticker.file_enc_sha256 = Some(sticker_upload.file_enc_sha256.to_vec());
    sticker.file_sha256 = Some(sticker_upload.file_sha256.to_vec());
    sticker.file_length = Some(sticker_upload.file_length);
    sticker.media_key_timestamp = Some(sticker_upload.media_key_timestamp);
    sticker.mimetype = Some("image/webp".into());
    sticker.width = Some(request.width);
    sticker.height = Some(request.height);
    sticker.is_animated = Some(request.animated);
    sticker.audio = Some(wa::message::sticker_message::Audio::AudioMessage(Box::new(audio)));

    // El sticker va envuelto en `audioStickerMessage` (campo 134, FutureProofMessage):
    // así lo reconocen los teléfonos como sticker con sonido. Un sticker suelto con
    // audioMessage llega, pero mudo.
    let mut inner = wa::Message::default();
    inner.sticker_message = MessageField::some(sticker);
    let mut wrapper = wa::message::FutureProofMessage::default();
    wrapper.message = MessageField::some(inner);
    let mut message = wa::Message::default();
    message.audio_sticker_message = MessageField::some(wrapper);

    client
        .send_message(to, message)
        .await
        .map_err(|e| format!("No se pudo enviar: {e}"))?;
    Ok(())
}
