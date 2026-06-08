mod db;
mod timer;

use db::DbPath;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::Manager;

#[tauri::command]
fn start_timer(
    db_path: tauri::State<DbPath>,
    timer: tauri::State<timer::Timer>,
    todo_id: i64,
) -> Result<(), String> {
    let conn = rusqlite::Connection::open(&db_path.0).map_err(|e| e.to_string())?;
    let (total, elapsed, name) = conn
        .query_row(
            "SELECT time, elapsed, name FROM clocks WHERE id = ?1",
            rusqlite::params![todo_id],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                ))
            },
        )
        .map_err(|e| e.to_string())?;

    let mut s = timer.state.lock().unwrap();
    s.active_todo_id = Some(todo_id);
    s.task_name = name;
    s.elapsed = elapsed;
    s.total = total;
    s.running = true;

    Ok(())
}

#[tauri::command]
fn pause_timer(timer: tauri::State<timer::Timer>) -> Result<i64, String> {
    let mut s = timer.state.lock().unwrap();
    s.running = false;
    let elapsed = s.elapsed;
    Ok(elapsed)
}

#[tauri::command]
fn resume_timer(timer: tauri::State<timer::Timer>, todo_id: i64) -> Result<(), String> {
    let mut s = timer.state.lock().unwrap();
    s.active_todo_id = Some(todo_id);
    s.running = true;
    Ok(())
}

#[tauri::command]
fn get_timer_state(timer: tauri::State<timer::Timer>) -> Result<timer::TimerState, String> {
    let s = timer.state.lock().unwrap();
    Ok(timer::TimerState {
        active_todo_id: s.active_todo_id,
        task_name: s.task_name.clone(),
        elapsed: s.elapsed,
        total: s.total,
        running: s.running,
    })
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn pin_to_desktop(window: tauri::Window) -> Result<(), String> {
    use raw_window_handle::HasWindowHandle;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetDesktopWindow, SetParent, SetWindowPos, HWND_BOTTOM, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    };
    let handle = window.window_handle().map_err(|e| e.to_string())?;
    let raw = handle.as_raw();
    match raw {
        raw_window_handle::RawWindowHandle::Win32(win32) => {
            unsafe {
                let hwnd = win32.hwnd.get() as *mut std::ffi::c_void;
                let desktop = GetDesktopWindow();
                SetParent(hwnd, desktop);
                SetWindowPos(hwnd, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            }
            Ok(())
        }
        _ => Err("Not a Windows window".into()),
    }
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn unpin_from_desktop(window: tauri::Window) -> Result<(), String> {
    use raw_window_handle::HasWindowHandle;
    use windows_sys::Win32::UI::WindowsAndMessaging::SetParent;
    let handle = window.window_handle().map_err(|e| e.to_string())?;
    let raw = handle.as_raw();
    match raw {
        raw_window_handle::RawWindowHandle::Win32(win32) => {
            unsafe {
                let hwnd = win32.hwnd.get() as *mut std::ffi::c_void;
                SetParent(hwnd, std::ptr::null_mut());
            }
            Ok(())
        }
        _ => Err("Not a Windows window".into()),
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn pin_to_desktop() -> Result<(), String> {
    Err("Not supported on this platform".into())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn unpin_from_desktop() -> Result<(), String> {
    Err("Not supported on this platform".into())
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
            db::init_db(&db_path).expect("Failed to initialize database");
            app.manage(DbPath(db_path));

            let handle = app.handle().clone();
            let timer_state = timer::Timer::new(handle);
            app.manage(timer_state);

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
                .on_menu_event(|app, event| {
                    match event.id.as_ref() {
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
                    }
                })
                .build(app)
                .expect("Failed to build tray icon");

            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            db::create_clock,
            db::delete_clock,
            db::get_clocks,
            db::update_elapsed,
            db::reset_todo,
            db::reset_all,
            start_timer,
            pause_timer,
            resume_timer,
            get_timer_state,
            pin_to_desktop,
            unpin_from_desktop,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
