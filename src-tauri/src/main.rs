// Prevents additional console window on Windows in release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod google;
mod llm;
mod telegram;
mod whatsapp;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            google::google_oauth_start,
            google::google_oauth_status,
            google::google_oauth_disconnect,
            google::gmail_search,
            google::gmail_get,
            google::gmail_draft,
            google::gmail_labels_create,
            google::gmail_labels_modify,
            google::calendar_events_list,
            google::calendar_events_create,
            llm::llm_call,
            telegram::telegram_send_message,
            telegram::telegram_get_updates,
            telegram::telegram_send_photo,
            whatsapp::whatsapp_status,
            whatsapp::whatsapp_qr,
            whatsapp::whatsapp_login,
            whatsapp::whatsapp_logout,
            whatsapp::whatsapp_send_message,
            whatsapp::whatsapp_get_inbox,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
