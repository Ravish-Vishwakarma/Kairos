mod db;
mod ics;
mod recurrence;
mod timer;

use db::DbPath;
use tauri::menu::{CheckMenuItem, CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Manager, PhysicalPosition, WebviewWindow, WindowEvent, Wry,
};

const MAIN_LABEL: &str = "main";
const PINNED_LABEL: &str = "compact";

struct PinnedMenuItem(CheckMenuItem<Wry>);

fn set_pinned_menu_checked(app: &AppHandle, checked: bool) {
    if let Some(state) = app.try_state::<PinnedMenuItem>() {
        let _ = state.0.set_checked(checked);
    }
}

fn position_pinned_window(app: &AppHandle, window: &WebviewWindow) {
    let monitor = app
        .get_webview_window(MAIN_LABEL)
        .and_then(|main| main.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else {
        return;
    };
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let width = (window.outer_size().map(|size| size.width).unwrap_or(0)) as i32;
    let height = (window.outer_size().map(|size| size.height).unwrap_or(0)) as i32;
    let fallback_width = (284.0 * scale).round() as i32;
    let fallback_height = (56.0 * scale).round() as i32;
    let width = if width > 0 { width } else { fallback_width };
    let height = if height > 0 { height } else { fallback_height };
    let margin = (18.0 * scale).round() as i32;
    let x = area.position.x + area.size.width as i32 - width - margin;
    let y = area.position.y + area.size.height as i32 - height - margin;
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

fn show_pinned(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(PINNED_LABEL) {
        let _ = window.show();
        let _ = window.set_always_on_top(true);
        let _ = window.set_focus();
        set_pinned_menu_checked(app, true);
    }
}

fn hide_pinned(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(PINNED_LABEL) {
        let _ = window.hide();
    }
    set_pinned_menu_checked(app, false);
}

fn is_pinned_visible(app: &AppHandle) -> bool {
    app.get_webview_window(PINNED_LABEL)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false)
}

fn toggle_pinned(app: &AppHandle) {
    if is_pinned_visible(app) {
        hide_pinned(app);
    } else {
        show_pinned(app);
    }
}

#[tauri::command]
fn show_pinned_widget(app: AppHandle) -> Result<(), String> {
    if app.get_webview_window(PINNED_LABEL).is_none() {
        return Err("Pinned widget window is not available".into());
    }
    show_pinned(&app);
    Ok(())
}

#[tauri::command]
fn hide_pinned_widget(app: AppHandle) -> Result<(), String> {
    hide_pinned(&app);
    Ok(())
}

#[tauri::command]
fn toggle_pinned_widget(app: AppHandle) -> Result<bool, String> {
    toggle_pinned(&app);
    Ok(is_pinned_visible(&app))
}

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

            // The pinned widget is its own small always-on-top window. Position it
            // once at startup; afterwards it keeps wherever the user drags it.
            if let Some(pinned) = app.get_webview_window(PINNED_LABEL) {
                let app_handle = app.handle().clone();
                position_pinned_window(app.handle(), &pinned);
                pinned.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        if let Some(window) = app_handle.get_webview_window(PINNED_LABEL) {
                            let _ = window.hide();
                        }
                        set_pinned_menu_checked(&app_handle, false);
                    }
                });
            }

            // Closing the main window keeps Kairos running in the system tray.
            // Show (or left-click the tray icon) restores it; Quit exits the app.
            if let Some(main) = app.get_webview_window(MAIN_LABEL) {
                let app_handle = app.handle().clone();
                main.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        if let Some(window) = app_handle.get_webview_window(MAIN_LABEL) {
                            let _ = window.hide();
                        }
                    }
                });
            }

            let show_item = MenuItemBuilder::with_id("show", "Show")
                .build(app)
                .expect("Failed to build menu item");
            let hide_item = MenuItemBuilder::with_id("hide", "Hide")
                .build(app)
                .expect("Failed to build menu item");
            let pinned_item = CheckMenuItemBuilder::with_id("pinned", "Pinned widget")
                .checked(false)
                .build(app)
                .expect("Failed to build pinned menu item");
            app.manage(PinnedMenuItem(pinned_item.clone()));

            let quit = MenuItemBuilder::with_id("quit", "Quit")
                .build(app)
                .expect("Failed to build menu item");
            let menu = MenuBuilder::new(app)
                .item(&show_item)
                .item(&hide_item)
                .separator()
                .item(&pinned_item)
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
                        if let Some(window) = app.get_webview_window(MAIN_LABEL) {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "hide" => {
                        if let Some(window) = app.get_webview_window(MAIN_LABEL) {
                            let _ = window.hide();
                        }
                    }
                    "pinned" => {
                        toggle_pinned(app);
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
                                if let Some(window) = tray.app_handle().get_webview_window(MAIN_LABEL)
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
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .invoke_handler(tauri::generate_handler![
            db::get_events,
            db::get_event,
            db::create_event,
            db::update_event,
            db::delete_event,
            db::update_occurrence,
            db::delete_occurrence,
            db::get_settings,
            db::save_settings,
            db::export_backup,
            db::import_backup,
            recurrence::get_occurrences,
            ics::export_ics,
            ics::import_ics,
            show_pinned_widget,
            hide_pinned_widget,
            toggle_pinned_widget,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
