mod db;
mod timer;

use db::DbPath;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let app_dir = app
                .path()
                .app_data_dir()
                .expect("Failed to get app data dir");
            std::fs::create_dir_all(&app_dir).expect("Failed to create app data dir");
            let db_path = app_dir.join("clock.db");

            // Preserve existing data when upgrading from the old identifier
            // (`com.ravish.task-clock`) to the Kairos identifier.
            if !db_path.exists() {
                if let Ok(data_dir) = app.path().data_dir() {
                    let old_db = data_dir
                        .join("com.ravish.task-clock")
                        .join("clock.db");
                    if old_db.exists() {
                        let _ = std::fs::copy(&old_db, &db_path);
                    }
                }
            }

            db::init_db(&db_path).expect("Failed to initialize database");

            let handle = app.handle().clone();
            let timer_db_path = db_path.clone();
            app.manage(DbPath(db_path));
            timer::spawn(handle, timer_db_path);

            let show_item = MenuItemBuilder::with_id("show", "Show")
                .build(app)
                .expect("Failed to build menu item");
            let hide_item = MenuItemBuilder::with_id("hide", "Hide")
                .build(app)
                .expect("Failed to build menu item");
            let quit = MenuItemBuilder::with_id("quit", "Quit")
                .build(app)
                .expect("Failed to build menu item");
            let menu = MenuBuilder::new(app)
                .item(&show_item)
                .item(&hide_item)
                .separator()
                .item(&quit)
                .build()
                .expect("Failed to build menu");

            TrayIconBuilder::new()
                .icon(app.default_window_icon().cloned().unwrap())
                .menu(&menu)
                .tooltip("Kairos")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "hide" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.hide();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button, .. } = event {
                        match button {
                            MouseButton::Left => {
                                if let Some(window) = tray.app_handle().get_webview_window("main")
                                {
                                    let _ = window.show();
                                    let _ = window.set_focus();
                                }
                            }

                            _ => {}
                        }
                    }
                })
                .build(app)
                .expect("Failed to build tray icon");

            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .invoke_handler(tauri::generate_handler![
            db::get_events,
            db::create_event,
            db::update_event,
            db::delete_event,
            db::get_settings,
            db::save_settings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
