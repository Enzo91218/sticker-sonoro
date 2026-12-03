// El procesamiento de imagen, audio y video ocurre en el WebView (WebCodecs).
// El lado nativo expone los diálogos de archivo y el envío por WhatsApp.
mod whatsapp;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Registro en la consola (RUST_LOG cambia el nivel). Sirve para diagnosticar la vinculación.
    let _ = env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("warn,whatsapp_rust=info,sticker_sonoro_lib=info")).try_init();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(whatsapp::WaState::default())
        .invoke_handler(tauri::generate_handler![
            whatsapp::wa_status,
            whatsapp::wa_connect,
            whatsapp::wa_logout,
            whatsapp::wa_pair_code,
            whatsapp::wa_groups,
            whatsapp::wa_send_sticker,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Sticker Sonoro");
}
