#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem},
    Manager, WindowEvent, Emitter,
};
use tauri_plugin_global_shortcut::GlobalShortcutExt;

mod commands;
use commands::*;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            open_file_dialog,
            read_file,
            get_file_metadata,
            save_preferences,
            load_preferences,
            extract_pdf_text,
            extract_epub_text,
            extract_rtf_text,
            export_audio_to_mp3,
            save_playlist,
            get_files_in_directory
        ])
        .on_window_event(|window, event| match event {
            WindowEvent::DragDrop(drag_drop_event) => {
                if let tauri::DragDropEvent::Drop { paths, .. } = drag_drop_event {
                    let _ = window.emit("file-drop", paths);
                }
            }
            _ => {}
        })
        .setup(|app| {
            // Create tray menu
            let open = MenuItemBuilder::with_id("open", "Open").build(app)?;
            let play_pause = MenuItemBuilder::with_id("play_pause", "Play/Pause").build(app)?;
            let preferences = MenuItemBuilder::with_id("preferences", "Preferences").build(app)?;
            let quit = MenuItemBuilder::with_id("quit", "Quit").build(app)?;
            let _separator = PredefinedMenuItem::separator(app)?;
            
            let menu = MenuBuilder::new(app)
                .item(&open)
                .item(&play_pause)
                .separator()
                .item(&preferences)
                .separator()
                .item(&quit)
                .build()?;

            // Create system tray
            let _tray = TrayIconBuilder::new()
                .menu(&menu)
                .on_menu_event(move |app, event| match event.id().as_ref() {
                    "open" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "play_pause" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.emit("play-pause", ());
                        }
                    }
                    "preferences" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.emit("open-preferences", ());
                        }
                    }
                    "quit" => {
                        std::process::exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                })
                .build(app)?;

            // Global shortcuts are registered in the frontend JavaScript
            // to avoid conflicts and provide better error handling

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}