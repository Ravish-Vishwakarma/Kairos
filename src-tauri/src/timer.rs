use crate::db::{
    format_dt, load_events, load_overrides, open_db, parse_dt, DEFAULT_NOTIFICATION_BODY,
    DEFAULT_NOTIFICATION_TITLE, MAX_REMINDER_MINUTES,
};
use crate::recurrence::expand_event;
use chrono::{Duration, Local};
use std::collections::HashSet;
use std::path::PathBuf;
use std::thread;
use std::time::Duration as StdDuration;
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;

fn placeholder_values(tasks: &[(String, String, String)]) -> (String, String, String) {
    let names = tasks
        .iter()
        .map(|(name, _, _)| name.as_str())
        .collect::<Vec<_>>()
        .join(", ");
    let descriptions = tasks
        .iter()
        .filter(|(_, description, _)| !description.trim().is_empty())
        .map(|(_, description, _)| description.trim())
        .collect::<Vec<_>>()
        .join(", ");
    let locations = tasks
        .iter()
        .filter(|(_, _, location)| !location.trim().is_empty())
        .map(|(_, _, location)| location.trim())
        .collect::<Vec<_>>()
        .join(", ");
    (names, descriptions, locations)
}

fn fill_template(template: &str, tasks: &[(String, String, String)]) -> String {
    let (names, descriptions, locations) = placeholder_values(tasks);
    template
        .replace("{task}", &names)
        .replace("{description}", &descriptions)
        .replace("{location}", &locations)
}

fn build_notification_title(
    template: &str,
    tasks: &[(String, String, String)],
) -> String {
    fill_template(template, tasks)
}

fn build_notification_body(
    template: &str,
    tasks: &[(String, String, String)],
) -> String {
    if template.contains("{task}")
        || template.contains("{description}")
        || template.contains("{location}")
    {
        return fill_template(template, tasks);
    }
    if tasks.len() > 1 {
        let list = tasks
            .iter()
            .map(|(name, description, location)| {
                let mut line = format!("• {}", name);
                let description = description.trim();
                if !description.is_empty() {
                    line.push_str(&format!(" — {}", description));
                }
                let location = location.trim();
                if !location.is_empty() {
                    line.push_str(&format!(" @ {}", location));
                }
                line
            })
            .collect::<Vec<_>>()
            .join("\n");
        return format!("{}\n{}", template, list);
    }
    template.to_string()
}

/// Spawns the background clock. Every second it broadcasts the local time to
/// the UI and checks whether any scheduled reminder has become due, firing a
/// native notification when it has.
pub fn spawn(app_handle: AppHandle, db_path: PathBuf) {
    thread::spawn(move || {
        let conn = open_db(&db_path).ok();
        let mut prev_dt = Local::now().naive_local();
        let mut prev_ts = Local::now().timestamp();
        let mut fired: HashSet<String> = HashSet::new();

        loop {
            thread::sleep(StdDuration::from_millis(1000));

            let now = Local::now();
            let now_dt = now.naive_local();
            let now_ts = now.timestamp();
            let _ = app_handle.emit(
                "clock-tick",
                serde_json::json!({
                    "now": format_dt(now_dt),
                    "nowMs": now.timestamp_millis()
                }),
            );

            let elapsed_wall = now_ts - prev_ts;
            if elapsed_wall <= 0 || elapsed_wall > 15 {
                // Skip giant jumps (system sleep/resume) so we do not spam
                // notifications for reminders that passed while suspended.
                prev_dt = now_dt;
                prev_ts = now_ts;
                continue;
            }

            let Some(c) = conn.as_ref() else {
                prev_dt = now_dt;
                prev_ts = now_ts;
                continue;
            };

            let events = load_events(c).unwrap_or_default();
            let overrides = load_overrides(c).unwrap_or_default();

            let mut notification_title = DEFAULT_NOTIFICATION_TITLE.to_string();
            let mut notification_body = DEFAULT_NOTIFICATION_BODY.to_string();
            if let Ok(mut stmt) = c.prepare("SELECT key, value FROM settings") {
                if let Ok(rows) = stmt.query_map([], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                }) {
                    for (key, value) in rows.flatten() {
                        let trimmed = value.trim();
                        if trimmed.is_empty() {
                            continue;
                        }
                        match key.as_str() {
                            "notification_title" => {
                                notification_title = trimmed.to_string();
                            }
                            "notification_body" => {
                                notification_body = trimmed.to_string();
                            }
                            _ => {}
                        }
                    }
                }
            }

            if events.is_empty() {
                prev_dt = now_dt;
                prev_ts = now_ts;
                continue;
            }

            let max_lead = events
                .iter()
                .filter_map(|e| e.reminder_minutes)
                .chain(overrides.iter().filter_map(|o| o.reminder_minutes))
                .max()
                .unwrap_or(0)
                .clamp(0, MAX_REMINDER_MINUTES);

            let range_start = prev_dt - Duration::seconds(1);
            let range_end = now_dt + Duration::minutes(max_lead) + Duration::seconds(2);

            let mut due_tasks: Vec<(String, String, String)> = Vec::new();
            for event in &events {
                let occurrences = expand_event(event, &overrides, range_start, range_end);
                for occ in occurrences {
                    let Some(reminder_minutes) = occ.reminder_minutes else {
                        continue;
                    };
                    let Some(start_dt) = parse_dt(&occ.start) else {
                        continue;
                    };
                    let reminder_time = start_dt - Duration::minutes(reminder_minutes.max(0));
                    if reminder_time > prev_dt && reminder_time <= now_dt {
                        let key = format!(
                            "{}|{}|{}",
                            occ.occurrence_key, occ.start, reminder_minutes
                        );
                        if fired.insert(key) {
                            due_tasks.push((
                                occ.name.clone(),
                                occ.description.clone(),
                                occ.location.clone(),
                            ));
                        }
                    }
                }
            }

            if !due_tasks.is_empty() {
                let title = build_notification_title(&notification_title, &due_tasks);
                let body = build_notification_body(&notification_body, &due_tasks);
                let _ = app_handle
                    .notification()
                    .builder()
                    .title(title)
                    .body(body)
                    .icon("icons/32x32.png")
                    .show();
            }

            if fired.len() > 20_000 {
                fired.clear();
            }
            prev_dt = now_dt;
            prev_ts = now_ts;
        }
    });
}
