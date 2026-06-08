use serde::Serialize;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;

#[derive(Clone, Serialize)]
pub struct TimerPayload {
    pub elapsed: i64,
    pub total: i64,
    pub active_todo_id: Option<i64>,
    pub running: bool,
}

#[derive(Clone, Serialize)]
pub struct TimerState {
    pub active_todo_id: Option<i64>,
    pub task_name: String,
    pub elapsed: i64,
    pub total: i64,
    pub running: bool,
}

pub struct Timer {
    pub state: Arc<Mutex<TimerState>>,
}

impl Timer {
    pub fn new(app_handle: AppHandle) -> Self {
        let state = Arc::new(Mutex::new(TimerState {
            active_todo_id: None,
            task_name: String::new(),
            elapsed: 0,
            total: 0,
            running: false,
        }));

        let thread_state = Arc::clone(&state);

        thread::spawn(move || loop {
            thread::sleep(Duration::from_secs(1));

            let mut s = thread_state.lock().unwrap();

            if s.running {
                s.elapsed += 1;

                let payload = TimerPayload {
                    elapsed: s.elapsed,
                    total: s.total,
                    active_todo_id: s.active_todo_id,
                    running: true,
                };

                let _ = app_handle.emit("timer-tick", &payload);

                if s.elapsed >= s.total {
                    s.running = false;

                    let todo_id = s.active_todo_id;
                    let name = s.task_name.clone();
                    let total = s.total;

                    if let Some(id) = todo_id {
                        let _ = app_handle.emit(
                            "timer-complete",
                            serde_json::json!({
                                "todo_id": id,
                                "elapsed": s.elapsed,
                                "total": total,
                            }),
                        );

                        let _ = app_handle
                            .notification()
                            .builder()
                            .title("Task Complete!")
                            .body(format!("\"{}\" is done!", name))
                            .icon("icons/32x32.png")
                            .show();
                    }
                }
            }
        });

        Timer { state }
    }
}
