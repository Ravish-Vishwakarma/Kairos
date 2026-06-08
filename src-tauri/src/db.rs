use rusqlite::{params, Connection, Result};
use serde::Serialize;
use std::path::PathBuf;

#[derive(Clone, Serialize)]
pub struct Clock {
    pub id: i64,
    pub name: String,
    pub time: i64,
    pub elapsed: i64,
}

pub struct DbPath(pub PathBuf);

#[tauri::command]
pub fn get_clocks(db_path: tauri::State<DbPath>) -> Result<Vec<Clock>, String> {
    let conn = Connection::open(&db_path.0).map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare("SELECT id, name, time, elapsed FROM clocks ORDER BY id")
        .map_err(|e| e.to_string())?;

    let clocks = stmt
        .query_map([], |row| {
            Ok(Clock {
                id: row.get(0)?,
                name: row.get(1)?,
                time: row.get(2)?,
                elapsed: row.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let result: Vec<Clock> = clocks
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(result)
}

pub fn init_db(db_path: &PathBuf) -> Result<(), String> {
    let conn = Connection::open(db_path).map_err(|e| e.to_string())?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS clocks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            time INTEGER NOT NULL,
            elapsed INTEGER NOT NULL DEFAULT 0
        )",
        [],
    )
    .map_err(|e| e.to_string())?;

    let _ = conn.execute("ALTER TABLE clocks ADD COLUMN elapsed INTEGER NOT NULL DEFAULT 0", []);
    let _ = conn.execute("ALTER TABLE clocks ADD COLUMN completed INTEGER NOT NULL DEFAULT 0", []);

    Ok(())
}

#[tauri::command]
pub fn create_clock(
    db_path: tauri::State<DbPath>,
    name: String,
    time: i64,
) -> Result<i64, String> {
    let conn = Connection::open(&db_path.0).map_err(|e| e.to_string())?;

    conn.execute(
        "INSERT INTO clocks (name, time, elapsed) VALUES (?1, ?2, 0)",
        params![name, time],
    )
    .map_err(|e| e.to_string())?;

    Ok(conn.last_insert_rowid())
}

#[tauri::command]
pub fn delete_clock(db_path: tauri::State<DbPath>, id: i64) -> Result<(), String> {
    let conn = Connection::open(&db_path.0).map_err(|e| e.to_string())?;

    conn.execute("DELETE FROM clocks WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;

    Ok(())
}

#[tauri::command]
pub fn update_elapsed(db_path: tauri::State<DbPath>, id: i64, elapsed: i64) -> Result<(), String> {
    let conn = Connection::open(&db_path.0).map_err(|e| e.to_string())?;

    conn.execute(
        "UPDATE clocks SET elapsed = ?1 WHERE id = ?2",
        params![elapsed, id],
    )
    .map_err(|e| e.to_string())?;

    Ok(())
}

#[tauri::command]
pub fn reset_todo(db_path: tauri::State<DbPath>, id: i64) -> Result<(), String> {
    let conn = Connection::open(&db_path.0).map_err(|e| e.to_string())?;

    conn.execute(
        "UPDATE clocks SET elapsed = 0 WHERE id = ?1",
        params![id],
    )
    .map_err(|e| e.to_string())?;

    Ok(())
}

#[tauri::command]
pub fn reset_all(db_path: tauri::State<DbPath>) -> Result<(), String> {
    let conn = Connection::open(&db_path.0).map_err(|e| e.to_string())?;

    conn.execute("UPDATE clocks SET elapsed = 0", [])
        .map_err(|e| e.to_string())?;

    Ok(())
}
