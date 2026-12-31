use rusqlite::{params, Connection, Result};
use serde::Serialize;
use std::path::PathBuf;

pub const DAY_SECONDS: i64 = 86_400;

#[derive(Clone, Serialize, Debug)]
pub struct ScheduleEvent {
    pub id: i64,
    pub name: String,
    pub description: String,
    pub start: i64,
    pub duration: i64,
}

pub const DEFAULT_NOTIFICATION_TITLE: &str = "It's time!";
pub const DEFAULT_NOTIFICATION_BODY: &str = "It's time to do \"{task}\"";

#[derive(Clone, Serialize, Debug)]
pub struct Settings {
    pub title: String,
    pub body: String,
}

pub struct DbPath(pub PathBuf);

pub fn init_db(db_path: &PathBuf) -> Result<(), String> {
    let conn = Connection::open(db_path).map_err(|e| e.to_string())?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            start INTEGER NOT NULL,
            duration INTEGER NOT NULL
        )",
        [],
    )
    .map_err(|e| e.to_string())?;

    // Databases created before task descriptions existed.
    let _ = conn.execute(
        "ALTER TABLE events ADD COLUMN description TEXT NOT NULL DEFAULT ''",
        [],
    );

    conn.execute(
        "CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )",
        [],
    )
    .map_err(|e| e.to_string())?;

    conn.execute(
        "INSERT OR IGNORE INTO settings (key, value) VALUES ('notification_title', ?1)",
        params![DEFAULT_NOTIFICATION_TITLE],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT OR IGNORE INTO settings (key, value) VALUES ('notification_body', ?1)",
        params![DEFAULT_NOTIFICATION_BODY],
    )
    .map_err(|e| e.to_string())?;

    // Older versions stored countdown tasks in a `clocks` table. Import any
    // tasks that have not been imported yet, laying them out back-to-back from
    // 09:00 so no existing work is silently dropped.
    let has_clocks: bool = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'clocks'",
            [],
            |row| row.get::<_, i64>(0),
        )
        .map(|count| count > 0)
        .unwrap_or(false);

    if has_clocks {
        let already_migrated: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'clocks_migrated'",
                [],
                |row| row.get(0),
            )
            .unwrap_or(0);
        if already_migrated == 0 {
            let events_empty: i64 = conn
                .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
                .unwrap_or(0);
            if events_empty == 0 {
                let mut stmt = conn
                    .prepare("SELECT name, time FROM clocks ORDER BY id")
                    .map_err(|e| e.to_string())?;
                let rows = stmt
                    .query_map([], |row| {
                        Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
                    })
                    .map_err(|e| e.to_string())?;
                let mut cursor = 9 * 3600_i64;
                for row in rows {
                    if let Ok((name, time)) = row {
                        let duration = time.clamp(60, 8 * 3600);
                        if cursor + duration > DAY_SECONDS {
                            break;
                        }
                        let _ = conn.execute(
                            "INSERT INTO events (name, start, duration) VALUES (?1, ?2, ?3)",
                            params![name, cursor, duration],
                        );
                        cursor += duration;
                    }
                }
            }
            let _ = conn.execute("CREATE TABLE clocks_migrated (id INTEGER PRIMARY KEY)", []);
        }
    }

    Ok(())
}

#[tauri::command]
pub fn get_events(db_path: tauri::State<DbPath>) -> Result<Vec<ScheduleEvent>, String> {
    let conn = Connection::open(&db_path.0).map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare("SELECT id, name, description, start, duration FROM events ORDER BY start, id")
        .map_err(|e| e.to_string())?;

    let events = stmt
        .query_map([], |row| {
            Ok(ScheduleEvent {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                start: row.get(3)?,
                duration: row.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let result: Vec<ScheduleEvent> = events
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(result)
}

fn validate(name: &str, start: i64, duration: i64) -> Result<(String, i64, i64), String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("Task name cannot be empty".into());
    }
    if start < 0 || start >= DAY_SECONDS {
        return Err("Start time must be within the day".into());
    }
    let duration = duration.clamp(60, DAY_SECONDS - start);
    Ok((name, start, duration))
}

#[tauri::command]
pub fn create_event(
    db_path: tauri::State<DbPath>,
    name: String,
    description: String,
    start: i64,
    duration: i64,
) -> Result<i64, String> {
    let (name, start, duration) = validate(&name, start, duration)?;
    let description = description.trim().to_string();
    let conn = Connection::open(&db_path.0).map_err(|e| e.to_string())?;

    conn.execute(
        "INSERT INTO events (name, description, start, duration) VALUES (?1, ?2, ?3, ?4)",
        params![name, description, start, duration],
    )
    .map_err(|e| e.to_string())?;

    Ok(conn.last_insert_rowid())
}

#[tauri::command]
pub fn update_event(
    db_path: tauri::State<DbPath>,
    id: i64,
    name: String,
    description: String,
    start: i64,
    duration: i64,
) -> Result<(), String> {
    let (name, start, duration) = validate(&name, start, duration)?;
    let description = description.trim().to_string();
    let conn = Connection::open(&db_path.0).map_err(|e| e.to_string())?;

    conn.execute(
        "UPDATE events SET name = ?1, description = ?2, start = ?3, duration = ?4 WHERE id = ?5",
        params![name, description, start, duration, id],
    )
    .map_err(|e| e.to_string())?;

    Ok(())
}

#[tauri::command]
pub fn delete_event(db_path: tauri::State<DbPath>, id: i64) -> Result<(), String> {
    let conn = Connection::open(&db_path.0).map_err(|e| e.to_string())?;

    conn.execute("DELETE FROM events WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;

    Ok(())
}

fn read_setting(conn: &Connection, key: &str, fallback: &str) -> String {
    conn.query_row(
        "SELECT value FROM settings WHERE key = ?1",
        params![key],
        |row| row.get::<_, String>(0),
    )
    .unwrap_or_else(|_| fallback.to_string())
}

#[tauri::command]
pub fn get_settings(db_path: tauri::State<DbPath>) -> Result<Settings, String> {
    let conn = Connection::open(&db_path.0).map_err(|e| e.to_string())?;
    Ok(Settings {
        title: read_setting(&conn, "notification_title", DEFAULT_NOTIFICATION_TITLE),
        body: read_setting(&conn, "notification_body", DEFAULT_NOTIFICATION_BODY),
    })
}

#[tauri::command]
pub fn save_settings(
    db_path: tauri::State<DbPath>,
    title: String,
    body: String,
) -> Result<Settings, String> {
    let title = title.trim().to_string();
    let body = body.trim().to_string();
    if title.is_empty() {
        return Err("Notification title cannot be empty".into());
    }
    if body.is_empty() {
        return Err("Notification message cannot be empty".into());
    }
    let conn = Connection::open(&db_path.0).map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('notification_title', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![title],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('notification_body', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![body],
    )
    .map_err(|e| e.to_string())?;
    Ok(Settings { title, body })
}
