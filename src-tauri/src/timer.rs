use crate::db::{DEFAULT_NOTIFICATION_BODY, DEFAULT_NOTIFICATION_TITLE};
use chrono::{Local, Timelike};
use rusqlite::Connection;
use std::path::PathBuf;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;

fn seconds_since_midnight() -> (i64, i64) {
    let now = Local::now();
    let secs = now.num_seconds_from_midnight() as i64;
    (secs, now.timestamp())
}

fn placeholder_values(tasks: &[(String, String)]) -> (String, String) {
    let names = tasks
        .iter()
        .map(|(name, _)| name.as_str())
        .collect::<Vec<_>>()
        .join(", ");
    let descriptions = tasks
        .iter()
        .filter(|(_, description)| !description.trim().is_empty())
        .map(|(_, description)| description.trim())
        .collect::<Vec<_>>()
        .join(", ");
    (names, descriptions)
}

fn build_notification_title(template: &str, tasks: &[(String, String)]) -> String {
    let (names, descriptions) = placeholder_values(tasks);
    template
        .replace("{task}", &names)
        .replace("{description}", &descriptions)
}

fn build_notification_body(template: &str, tasks: &[(String, String)]) -> String {
    let (names, descriptions) = placeholder_values(tasks);
    if template.contains("{task}") || template.contains("{description}") {
        return template
            .replace("{task}", &names)
            .replace("{description}", &descriptions);
    }
    if tasks.len() > 1 {
        let list = tasks
            .iter()
            .map(|(name, description)| {
                let description = description.trim();
                if description.is_empty() {
                    format!("• {}", name)
                } else {
                    format!("• {} — {}", name, description)
                }
            })
            .collect::<Vec<_>>()
            .join("\n");
        return format!("{}\n{}", template, list);
    }
    template.to_string()
}

/// Spawns the background clock. Every second it broadcasts the local time to
/// the UI and checks whether any daily schedule event has just started, firing
/// a native notification when it has.
pub fn spawn(app_handle: AppHandle, db_path: PathBuf) {
    thread::spawn(move || {
        let conn = Connection::open(&db_path).ok();
        let (mut prev_sec, mut prev_ts) = seconds_since_midnight();
        // (id, name, description, start, duration)
        let mut events: Vec<(i64, String, String, i64, i64)> = Vec::new();
        let mut notification_title = DEFAULT_NOTIFICATION_TITLE.to_string();
        let mut notification_body = DEFAULT_NOTIFICATION_BODY.to_string();

        loop {
            thread::sleep(Duration::from_millis(1000));

            let (now_sec, now_ts) = seconds_since_midnight();

            // Refresh the event list once per second (cheap at this scale).
            // Keep the previous list in case the database is briefly locked.
            if let Some(c) = conn.as_ref() {
                if let Ok(mut stmt) = c
                    .prepare("SELECT id, name, description, start, duration FROM events ORDER BY start, id")
                {
                    if let Ok(rows) = stmt.query_map([], |row| {
                        Ok((
                            row.get::<_, i64>(0)?,
                            row.get::<_, String>(1)?,
                            row.get::<_, String>(2)?,
                            row.get::<_, i64>(3)?,
                            row.get::<_, i64>(4)?,
                        ))
                    }) {
                        if let Ok(loaded) = rows.collect::<Result<Vec<_>, _>>() {
                            events = loaded;
                        }
                    }
                }
            }

            if let Some(c) = conn.as_ref() {
                if let Ok(mut stmt) = c.prepare("SELECT key, value FROM settings") {
                    if let Ok(rows) = stmt.query_map([], |row| {
                        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                    }) {
                        if let Ok(loaded) = rows.collect::<Result<Vec<_>, _>>() {
                            for (key, value) in loaded {
                                let trimmed = value.trim();
                                if trimmed.is_empty() {
                                    continue;
                                }
                                match key.as_str() {
                                    "notification_title" => {
                                        notification_title = trimmed.to_string()
                                    }
                                    "notification_body" => {
                                        notification_body = trimmed.to_string()
                                    }
                                    _ => {}
                                }
                            }
                        }
                    }
                }
            }

            let _ = app_handle.emit("clock-tick", serde_json::json!({ "now": now_sec }));

            // Ignore giant jumps (system sleep/resume) so we do not spam
            // notifications for every slot that passed while suspended.
            let elapsed_wall = now_ts - prev_ts;
            if elapsed_wall > 0 && elapsed_wall <= 10 {
                let mut triggered_ids: Vec<i64> = Vec::new();
                for (id, name, description, start, _duration) in &events {
                    let crossed = if now_sec >= prev_sec {
                        *start > prev_sec && *start <= now_sec
                    } else {
                        // Midnight rollover
                        *start > prev_sec || *start <= now_sec
                    };
                    if crossed {
                        triggered_ids.push(*id);
                        let _ = app_handle.emit(
                            "task-start",
                            serde_json::json!({
                                "id": id,
                                "name": name,
                                "description": description,
                                "start": start
                            }),
                        );
                    }
                }

                if !triggered_ids.is_empty() {
                    // Include every task active at this moment, not only the
                    // one(s) whose start just passed, so overlapping tasks are
                    // all shown in a single notification.
                    let active_tasks: Vec<(String, String)> = events
                        .iter()
                        .filter(|(_, _, _, start, duration)| {
                            now_sec >= *start && now_sec < *start + *duration
                        })
                        .map(|(_, name, description, _, _)| {
                            (name.clone(), description.clone())
                        })
                        .collect();

                    let title = build_notification_title(&notification_title, &active_tasks);
                    let body = build_notification_body(&notification_body, &active_tasks);
                    let _ = app_handle
                        .notification()
                        .builder()
                        .title(title)
                        .body(body)
                        .icon("icons/32x32.png")
                        .show();
                }
            }

            prev_sec = now_sec;
            prev_ts = now_ts;
        }
    });
}
