use chrono::{Duration, Local, NaiveDateTime};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

pub const DT_FMT: &str = "%Y-%m-%dT%H:%M:%S";
pub const DAY_SECONDS: i64 = 86_400;
pub const MAX_REMINDER_MINUTES: i64 = 10_080; // 7 days

pub const DEFAULT_NOTIFICATION_TITLE: &str = "It's time!";
pub const DEFAULT_NOTIFICATION_BODY: &str = "It's time to do \"{task}\"";

pub struct DbPath(pub PathBuf);

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EventRecord {
    pub id: i64,
    #[serde(default)]
    pub uid: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub location: String,
    #[serde(default)]
    pub color: String,
    pub start: String,
    pub duration: i64,
    #[serde(default)]
    pub all_day: bool,
    #[serde(default)]
    pub rrule: String,
    #[serde(default)]
    pub exdates: Vec<String>,
    #[serde(default)]
    pub reminder_minutes: Option<i64>,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OverrideRecord {
    pub id: i64,
    pub event_id: i64,
    pub occurrence_start: String,
    #[serde(default)]
    pub cancelled: bool,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub location: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub start: String,
    #[serde(default)]
    pub duration: i64,
    #[serde(default)]
    pub all_day: bool,
    #[serde(default)]
    pub reminder_minutes: Option<i64>,
}

#[derive(Clone, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Occurrence {
    pub occurrence_key: String,
    pub event_id: i64,
    pub uid: String,
    pub name: String,
    pub description: String,
    pub location: String,
    pub color: String,
    pub start: String,
    pub end: String,
    pub duration: i64,
    pub all_day: bool,
    pub recurring: bool,
    pub original_start: Option<String>,
    pub master_start: String,
    pub reminder_minutes: Option<i64>,
    pub rrule: String,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EventInput {
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub location: String,
    #[serde(default)]
    pub color: String,
    pub start: String,
    pub duration: i64,
    #[serde(default)]
    pub all_day: bool,
    #[serde(default)]
    pub rrule: String,
    #[serde(default)]
    pub reminder_minutes: Option<i64>,
}

#[derive(Clone, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub title: String,
    pub body: String,
}

#[derive(Clone, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportBackupResult {
    pub events_imported: usize,
    pub overrides_imported: usize,
    pub settings_imported: usize,
    pub theme: Option<String>,
}

pub fn parse_dt(value: &str) -> Option<NaiveDateTime> {
    let trimmed = value.trim();
    NaiveDateTime::parse_from_str(trimmed, DT_FMT)
        .ok()
        .or_else(|| NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%dT%H:%M").ok())
}

pub fn format_dt(dt: NaiveDateTime) -> String {
    dt.format(DT_FMT).to_string()
}

pub fn open_db(path: &PathBuf) -> Result<Connection, String> {
    let conn = Connection::open(path).map_err(|e| e.to_string())?;
    conn.busy_timeout(std::time::Duration::from_millis(3000))
        .map_err(|e| e.to_string())?;
    let _ = conn.execute("PRAGMA foreign_keys = ON", []);
    Ok(conn)
}

pub fn new_uid() -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!(
        "kairos-{:x}-{:x}-{:x}@local",
        nanos,
        std::process::id(),
        COUNTER.fetch_add(1, Ordering::Relaxed)
    )
}

fn table_columns(conn: &Connection, table: &str) -> Vec<String> {
    let mut cols = Vec::new();
    if let Ok(mut stmt) = conn.prepare(&format!("PRAGMA table_info({})", table)) {
        if let Ok(rows) = stmt.query_map([], |row| row.get::<_, String>(1)) {
            for name in rows.flatten() {
                cols.push(name);
            }
        }
    }
    cols
}

fn table_exists(conn: &Connection, table: &str) -> bool {
    conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
        params![table],
        |row| row.get::<_, i64>(0),
    )
    .map(|count| count > 0)
    .unwrap_or(false)
}

struct LegacyEvent {
    name: String,
    description: String,
    start: i64,
    duration: i64,
}

pub fn init_db(db_path: &PathBuf) -> Result<(), String> {
    let conn = open_db(db_path)?;

    let mut legacy_events: Vec<LegacyEvent> = Vec::new();
    if table_exists(&conn, "events") {
        let cols = table_columns(&conn, "events");
        if !cols.contains(&"uid".to_string()) {
            // Old timer-style schema: start/duration are seconds from midnight,
            // implicitly repeating every day. Migrate to daily recurring events.
            let has_desc = cols.contains(&"description".to_string());
            let sql = if has_desc {
                "SELECT name, description, start, duration FROM events ORDER BY id"
            } else {
                "SELECT name, '', start, duration FROM events ORDER BY id"
            };
            if let Ok(mut stmt) = conn.prepare(sql) {
                if let Ok(rows) = stmt.query_map([], |row| {
                    Ok(LegacyEvent {
                        name: row.get(0)?,
                        description: row.get(1)?,
                        start: row.get(2)?,
                        duration: row.get(3)?,
                    })
                }) {
                    for row in rows.flatten() {
                        legacy_events.push(row);
                    }
                }
            }
            let _ = conn.execute("DROP TABLE events", []);
        }
    }

    conn.execute(
        "CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            uid TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            location TEXT NOT NULL DEFAULT '',
            color TEXT NOT NULL DEFAULT '',
            start TEXT NOT NULL,
            duration INTEGER NOT NULL,
            all_day INTEGER NOT NULL DEFAULT 0,
            rrule TEXT NOT NULL DEFAULT '',
            exdates TEXT NOT NULL DEFAULT '[]',
            reminder_minutes INTEGER
        )",
        [],
    )
    .map_err(|e| e.to_string())?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS event_overrides (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_id INTEGER NOT NULL,
            occurrence_start TEXT NOT NULL,
            cancelled INTEGER NOT NULL DEFAULT 0,
            name TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL DEFAULT '',
            location TEXT NOT NULL DEFAULT '',
            color TEXT NOT NULL DEFAULT '',
            start TEXT NOT NULL DEFAULT '',
            duration INTEGER NOT NULL DEFAULT 0,
            all_day INTEGER NOT NULL DEFAULT 0,
            reminder_minutes INTEGER,
            UNIQUE(event_id, occurrence_start),
            FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE
        )",
        [],
    )
    .map_err(|e| e.to_string())?;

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

    if !legacy_events.is_empty() {
        let today = Local::now().date_naive();
        for old in legacy_events {
            let start_secs = old.start.clamp(0, DAY_SECONDS - 60);
            let duration = old.duration.clamp(60, DAY_SECONDS - start_secs);
            let start_dt = today.and_hms_opt(0, 0, 0).unwrap()
                + Duration::seconds(start_secs);
            let name = if old.name.trim().is_empty() {
                "Untitled event".to_string()
            } else {
                old.name.trim().to_string()
            };
            let _ = conn.execute(
                "INSERT INTO events (uid, name, description, location, color, start, duration, all_day, rrule, exdates, reminder_minutes)
                 VALUES (?1, ?2, ?3, '', '', ?4, ?5, 0, 'FREQ=DAILY', '[]', 0)",
                params![
                    new_uid(),
                    name,
                    old.description,
                    format_dt(start_dt),
                    duration
                ],
            );
        }
    }

    // Very old versions stored countdown tasks in a `clocks` table. Import any
    // that have not been imported yet, laid out back-to-back from 09:00.
    if table_exists(&conn, "clocks") && !table_exists(&conn, "clocks_migrated") {
        let events_empty: i64 = conn
            .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
            .unwrap_or(0);
        if events_empty == 0 {
            let today = Local::now().date_naive();
            let mut cursor = 9 * 3600_i64;
            if let Ok(mut stmt) = conn.prepare("SELECT name, time FROM clocks ORDER BY id") {
                if let Ok(rows) = stmt.query_map([], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
                }) {
                    for row in rows.flatten() {
                        let (name, time) = row;
                        let duration = time.clamp(60, 8 * 3600);
                        if cursor + duration > DAY_SECONDS {
                            break;
                        }
                        let start_dt = today.and_hms_opt(0, 0, 0).unwrap()
                            + Duration::seconds(cursor);
                        let _ = conn.execute(
                            "INSERT INTO events (uid, name, description, location, color, start, duration, all_day, rrule, exdates, reminder_minutes)
                             VALUES (?1, ?2, '', '', '', ?3, ?4, 0, 'FREQ=DAILY', '[]', 0)",
                            params![new_uid(), name, format_dt(start_dt), duration],
                        );
                        cursor += duration;
                    }
                }
            }
        }
        let _ = conn.execute("CREATE TABLE clocks_migrated (id INTEGER PRIMARY KEY)", []);
    }

    Ok(())
}

pub fn load_events(conn: &Connection) -> Result<Vec<EventRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, uid, name, description, location, color, start, duration, all_day, rrule, exdates, reminder_minutes
             FROM events ORDER BY start, id",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            let exdates_text: String = row.get(10)?;
            let exdates: Vec<String> =
                serde_json::from_str(&exdates_text).unwrap_or_default();
            Ok(EventRecord {
                id: row.get(0)?,
                uid: row.get(1)?,
                name: row.get(2)?,
                description: row.get(3)?,
                location: row.get(4)?,
                color: row.get(5)?,
                start: row.get(6)?,
                duration: row.get(7)?,
                all_day: row.get::<_, i64>(8)? != 0,
                rrule: row.get(9)?,
                exdates,
                reminder_minutes: row.get(11)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

pub fn load_overrides(conn: &Connection) -> Result<Vec<OverrideRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, event_id, occurrence_start, cancelled, name, description, location, color, start, duration, all_day, reminder_minutes
             FROM event_overrides ORDER BY event_id, occurrence_start",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(OverrideRecord {
                id: row.get(0)?,
                event_id: row.get(1)?,
                occurrence_start: row.get(2)?,
                cancelled: row.get::<_, i64>(3)? != 0,
                name: row.get(4)?,
                description: row.get(5)?,
                location: row.get(6)?,
                color: row.get(7)?,
                start: row.get(8)?,
                duration: row.get(9)?,
                all_day: row.get::<_, i64>(10)? != 0,
                reminder_minutes: row.get(11)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

fn load_event(conn: &Connection, id: i64) -> Result<Option<EventRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, uid, name, description, location, color, start, duration, all_day, rrule, exdates, reminder_minutes
             FROM events WHERE id = ?1",
        )
        .map_err(|e| e.to_string())?;
    let mut rows = stmt
        .query_map(params![id], |row| {
            let exdates_text: String = row.get(10)?;
            let exdates: Vec<String> =
                serde_json::from_str(&exdates_text).unwrap_or_default();
            Ok(EventRecord {
                id: row.get(0)?,
                uid: row.get(1)?,
                name: row.get(2)?,
                description: row.get(3)?,
                location: row.get(4)?,
                color: row.get(5)?,
                start: row.get(6)?,
                duration: row.get(7)?,
                all_day: row.get::<_, i64>(8)? != 0,
                rrule: row.get(9)?,
                exdates,
                reminder_minutes: row.get(11)?,
            })
        })
        .map_err(|e| e.to_string())?;
    match rows.next() {
        Some(row) => row.map(Some).map_err(|e| e.to_string()),
        None => Ok(None),
    }
}

fn is_hex_color(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 7 || bytes[0] != b'#' {
        return false;
    }
    bytes[1..].iter().all(|b| b.is_ascii_hexdigit())
}

fn normalize_input(input: &EventInput) -> Result<(EventInput, NaiveDateTime), String> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err("Event name cannot be empty".into());
    }
    if name.chars().count() > 200 {
        return Err("Event name is too long".into());
    }
    let start_dt = parse_dt(&input.start).ok_or("Invalid start date/time")?;
    let all_day = input.all_day;

    let (start_dt, duration) = if all_day {
        let date = start_dt.date();
        let days = ((input.duration.max(0) + DAY_SECONDS - 1) / DAY_SECONDS).max(1);
        (
            date.and_hms_opt(0, 0, 0).unwrap(),
            days.min(3660) * DAY_SECONDS,
        )
    } else {
        let duration = input.duration.clamp(60, 60 * 60 * 24 * 366);
        (start_dt, duration)
    };

    let rrule_upper = input.rrule.trim().to_uppercase();
    let rrule = rrule_upper
        .strip_prefix("RRULE:")
        .unwrap_or(&rrule_upper)
        .trim()
        .to_string();
    if !rrule.is_empty() && !rrule.contains("FREQ=") {
        return Err("Invalid recurrence rule".into());
    }

    let color = input.color.trim().to_string();
    if !color.is_empty() && !is_hex_color(&color) {
        return Err("Invalid event color".into());
    }

    let reminder_minutes = input
        .reminder_minutes
        .map(|m| m.clamp(0, MAX_REMINDER_MINUTES));

    let description = input.description.trim().to_string();
    let location = input.location.trim().to_string();

    let normalized = EventInput {
        name,
        description,
        location,
        color,
        start: format_dt(start_dt),
        duration,
        all_day,
        rrule,
        reminder_minutes,
    };
    Ok((normalized, start_dt))
}

#[tauri::command]
pub fn get_events(db_path: tauri::State<DbPath>) -> Result<Vec<EventRecord>, String> {
    let conn = open_db(&db_path.0)?;
    load_events(&conn)
}

#[tauri::command]
pub fn get_event(db_path: tauri::State<DbPath>, id: i64) -> Result<EventRecord, String> {
    let conn = open_db(&db_path.0)?;
    load_event(&conn, id)?.ok_or_else(|| "Event not found".to_string())
}

#[tauri::command]
pub fn create_event(db_path: tauri::State<DbPath>, input: EventInput) -> Result<i64, String> {
    let (input, start_dt) = normalize_input(&input)?;
    let conn = open_db(&db_path.0)?;
    let uid = new_uid();
    conn.execute(
        "INSERT INTO events (uid, name, description, location, color, start, duration, all_day, rrule, exdates, reminder_minutes)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, '[]', ?10)",
        params![
            uid,
            input.name,
            input.description,
            input.location,
            input.color,
            format_dt(start_dt),
            input.duration,
            input.all_day as i64,
            input.rrule,
            input.reminder_minutes
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
pub fn update_event(
    db_path: tauri::State<DbPath>,
    id: i64,
    input: EventInput,
) -> Result<(), String> {
    let (input, start_dt) = normalize_input(&input)?;
    let conn = open_db(&db_path.0)?;
    let old: Option<(String, String)> = conn
        .query_row(
            "SELECT rrule, start FROM events WHERE id = ?1",
            params![id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let (old_rrule, old_start) = old.ok_or_else(|| "Event not found".to_string())?;

    conn.execute(
        "UPDATE events SET name = ?1, description = ?2, location = ?3, color = ?4,
            start = ?5, duration = ?6, all_day = ?7, rrule = ?8, reminder_minutes = ?9
         WHERE id = ?10",
        params![
            input.name,
            input.description,
            input.location,
            input.color,
            format_dt(start_dt),
            input.duration,
            input.all_day as i64,
            input.rrule,
            input.reminder_minutes,
            id
        ],
    )
    .map_err(|e| e.to_string())?;

    if old_rrule.trim() != input.rrule.trim() || old_start != input.start {
        let _ = conn.execute(
            "DELETE FROM event_overrides WHERE event_id = ?1",
            params![id],
        );
        let _ = conn.execute(
            "UPDATE events SET exdates = '[]' WHERE id = ?1",
            params![id],
        );
    }
    Ok(())
}

#[tauri::command]
pub fn delete_event(db_path: tauri::State<DbPath>, id: i64) -> Result<(), String> {
    let conn = open_db(&db_path.0)?;
    let _ = conn.execute(
        "DELETE FROM event_overrides WHERE event_id = ?1",
        params![id],
    );
    conn.execute("DELETE FROM events WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn update_occurrence(
    db_path: tauri::State<DbPath>,
    event_id: i64,
    occurrence_start: String,
    input: EventInput,
) -> Result<(), String> {
    let (input, start_dt) = normalize_input(&input)?;
    let occ_dt = parse_dt(&occurrence_start).ok_or("Invalid occurrence start")?;
    let conn = open_db(&db_path.0)?;
    let exists: Option<i64> = conn
        .query_row(
            "SELECT id FROM events WHERE id = ?1",
            params![event_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if exists.is_none() {
        return Err("Event not found".into());
    }
    conn.execute(
        "INSERT INTO event_overrides (event_id, occurrence_start, cancelled, name, description, location, color, start, duration, all_day, reminder_minutes)
         VALUES (?1, ?2, 0, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(event_id, occurrence_start) DO UPDATE SET
            cancelled = 0,
            name = excluded.name,
            description = excluded.description,
            location = excluded.location,
            color = excluded.color,
            start = excluded.start,
            duration = excluded.duration,
            all_day = excluded.all_day,
            reminder_minutes = excluded.reminder_minutes",
        params![
            event_id,
            format_dt(occ_dt),
            input.name,
            input.description,
            input.location,
            input.color,
            format_dt(start_dt),
            input.duration,
            input.all_day as i64,
            input.reminder_minutes
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn delete_occurrence(
    db_path: tauri::State<DbPath>,
    event_id: i64,
    occurrence_start: String,
) -> Result<(), String> {
    let occ_dt = parse_dt(&occurrence_start).ok_or("Invalid occurrence start")?;
    let conn = open_db(&db_path.0)?;
    conn.execute(
        "INSERT INTO event_overrides (event_id, occurrence_start, cancelled)
         VALUES (?1, ?2, 1)
         ON CONFLICT(event_id, occurrence_start) DO UPDATE SET cancelled = 1",
        params![event_id, format_dt(occ_dt)],
    )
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
    let conn = open_db(&db_path.0)?;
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
    let conn = open_db(&db_path.0)?;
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

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupFile {
    version: u32,
    #[serde(default)]
    exported_at: String,
    #[serde(default)]
    theme: Option<String>,
    #[serde(default)]
    events: Vec<EventRecord>,
    #[serde(default)]
    overrides: Vec<OverrideRecord>,
    #[serde(default)]
    settings: HashMap<String, String>,
}

#[tauri::command]
pub fn export_backup(
    db_path: tauri::State<DbPath>,
    path: String,
    theme: Option<String>,
) -> Result<(), String> {
    let conn = open_db(&db_path.0)?;
    let events = load_events(&conn)?;
    let overrides = load_overrides(&conn)?;
    let mut settings = HashMap::new();
    if let Ok(mut stmt) = conn.prepare("SELECT key, value FROM settings") {
        if let Ok(rows) = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        }) {
            for (k, v) in rows.flatten() {
                settings.insert(k, v);
            }
        }
    }
    let backup = BackupFile {
        version: 1,
        exported_at: Local::now().to_rfc3339(),
        theme: theme.map(|t| t.trim().to_string()).filter(|t| !t.is_empty()),
        events,
        overrides,
        settings,
    };
    let json = serde_json::to_string_pretty(&backup).map_err(|e| e.to_string())?;
    std::fs::write(&path, format!("{}\n", json)).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn import_backup(
    db_path: tauri::State<DbPath>,
    path: String,
) -> Result<ImportBackupResult, String> {
    let content = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let backup: BackupFile =
        serde_json::from_str(&content).map_err(|e| format!("Invalid backup file: {}", e))?;
    if backup.version != 1 {
        return Err(format!("Unsupported backup version: {}", backup.version));
    }

    let mut conn = open_db(&db_path.0)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM event_overrides", [])
        .map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM events", [])
        .map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM settings", [])
        .map_err(|e| e.to_string())?;

    let mut events_imported = 0usize;
    for event in &backup.events {
        let uid = if event.uid.trim().is_empty() {
            new_uid()
        } else {
            event.uid.clone()
        };
        let start_dt = parse_dt(&event.start).unwrap_or_else(|| {
            Local::now().naive_local().date().and_hms_opt(0, 0, 0).unwrap()
        });
        let duration = if event.all_day {
            let days = ((event.duration.max(0) + DAY_SECONDS - 1) / DAY_SECONDS).max(1);
            days * DAY_SECONDS
        } else {
            event.duration.max(60)
        };
        let rrule_upper = event.rrule.trim().to_uppercase();
        let rrule = rrule_upper
            .strip_prefix("RRULE:")
            .unwrap_or(&rrule_upper)
            .trim()
            .to_string();
        let exdates = serde_json::to_string(&event.exdates).unwrap_or_else(|_| "[]".into());
        tx.execute(
            "INSERT INTO events (id, uid, name, description, location, color, start, duration, all_day, rrule, exdates, reminder_minutes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                event.id,
                uid,
                if event.name.trim().is_empty() {
                    "Untitled event".to_string()
                } else {
                    event.name.trim().to_string()
                },
                event.description,
                event.location,
                event.color,
                format_dt(start_dt),
                duration,
                event.all_day as i64,
                rrule,
                exdates,
                event
                    .reminder_minutes
                    .map(|m| m.clamp(0, MAX_REMINDER_MINUTES))
            ],
        )
        .map_err(|e| e.to_string())?;
        events_imported += 1;
    }

    let mut overrides_imported = 0usize;
    for ov in &backup.overrides {
        let start_dt = parse_dt(&ov.start);
        let occ_dt = match parse_dt(&ov.occurrence_start) {
            Some(dt) => dt,
            None => continue,
        };
        let duration = if ov.all_day {
            let days = ((ov.duration.max(0) + DAY_SECONDS - 1) / DAY_SECONDS).max(1);
            days * DAY_SECONDS
        } else {
            ov.duration.max(60)
        };
        let result = tx.execute(
            "INSERT INTO event_overrides (event_id, occurrence_start, cancelled, name, description, location, color, start, duration, all_day, reminder_minutes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(event_id, occurrence_start) DO UPDATE SET
                cancelled = excluded.cancelled,
                name = excluded.name,
                description = excluded.description,
                location = excluded.location,
                color = excluded.color,
                start = excluded.start,
                duration = excluded.duration,
                all_day = excluded.all_day,
                reminder_minutes = excluded.reminder_minutes",
            params![
                ov.event_id,
                format_dt(occ_dt),
                ov.cancelled as i64,
                ov.name,
                ov.description,
                ov.location,
                ov.color,
                start_dt.map(format_dt).unwrap_or_else(|| format_dt(occ_dt)),
                duration,
                ov.all_day as i64,
                ov
                    .reminder_minutes
                    .map(|m| m.clamp(0, MAX_REMINDER_MINUTES))
            ],
        );
        if result.is_ok() {
            overrides_imported += 1;
        }
    }

    let mut settings_imported = 0usize;
    for (key, value) in &backup.settings {
        tx.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
        .map_err(|e| e.to_string())?;
        settings_imported += 1;
    }

    tx.execute(
        "INSERT OR IGNORE INTO settings (key, value) VALUES ('notification_title', ?1)",
        params![DEFAULT_NOTIFICATION_TITLE],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT OR IGNORE INTO settings (key, value) VALUES ('notification_body', ?1)",
        params![DEFAULT_NOTIFICATION_BODY],
    )
    .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;

    let theme = backup
        .theme
        .map(|t| t.trim().to_string())
        .filter(|t| t == "dark" || t == "light");

    Ok(ImportBackupResult {
        events_imported,
        overrides_imported,
        settings_imported,
        theme,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base_input() -> EventInput {
        EventInput {
            name: "  Meeting  ".into(),
            description: "  notes ".into(),
            location: "  room ".into(),
            color: "#3B82F6".into(),
            start: "2027-05-03T14:30:00".into(),
            duration: 1800,
            all_day: false,
            rrule: "rrule:freq=weekly;byday=mo".into(),
            reminder_minutes: Some(999_999),
        }
    }

    #[test]
    fn normalizes_timed_event() {
        let (input, start) = normalize_input(&base_input()).unwrap();
        assert_eq!(input.name, "Meeting");
        assert_eq!(input.description, "notes");
        assert_eq!(input.location, "room");
        assert_eq!(input.color, "#3B82F6");
        assert_eq!(format_dt(start), "2027-05-03T14:30:00");
        assert_eq!(input.duration, 1800);
        assert_eq!(input.rrule, "FREQ=WEEKLY;BYDAY=MO");
        assert_eq!(input.reminder_minutes, Some(MAX_REMINDER_MINUTES));
    }

    #[test]
    fn normalizes_all_day_duration() {
        let mut raw = base_input();
        raw.all_day = true;
        raw.start = "2027-05-03T14:30:00".into();
        raw.duration = DAY_SECONDS * 2 + 10;
        raw.reminder_minutes = None;
        let (input, start) = normalize_input(&raw).unwrap();
        assert!(input.all_day);
        assert_eq!(format_dt(start), "2027-05-03T00:00:00");
        assert_eq!(input.duration, 3 * DAY_SECONDS);
        assert_eq!(input.reminder_minutes, None);
    }

    #[test]
    fn rejects_invalid_input() {
        let mut raw = base_input();
        raw.name = "   ".into();
        assert!(normalize_input(&raw).is_err());

        let mut raw = base_input();
        raw.start = "not a date".into();
        assert!(normalize_input(&raw).is_err());

        let mut raw = base_input();
        raw.color = "blue".into();
        assert!(normalize_input(&raw).is_err());

        let mut raw = base_input();
        raw.rrule = "BYDAY=MO".into();
        assert!(normalize_input(&raw).is_err());
    }
}
