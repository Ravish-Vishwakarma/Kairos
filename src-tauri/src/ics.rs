use crate::db::{
    format_dt, load_events, load_overrides, new_uid, open_db, parse_dt, DbPath, EventRecord,
    OverrideRecord, DAY_SECONDS, MAX_REMINDER_MINUTES,
};
use chrono::{DateTime, Duration, Local, NaiveDate, NaiveDateTime, Utc};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use tauri::State;

#[derive(Clone, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportIcsResult {
    pub events_imported: usize,
    pub overrides_imported: usize,
    pub skipped: usize,
}

fn ics_date(dt: NaiveDateTime) -> String {
    dt.format("%Y%m%d").to_string()
}

fn ics_datetime(dt: NaiveDateTime) -> String {
    dt.format("%Y%m%dT%H%M%S").to_string()
}

fn escape_text(input: &str) -> String {
    let mut out = String::new();
    for ch in input.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            ';' => out.push_str("\\;"),
            ',' => out.push_str("\\,"),
            '\n' => out.push_str("\\n"),
            '\r' => {}
            _ => out.push(ch),
        }
    }
    out
}

fn unescape_text(input: &str) -> String {
    let mut out = String::new();
    let mut chars = input.chars();
    while let Some(ch) = chars.next() {
        if ch == '\\' {
            match chars.next() {
                Some('n') | Some('N') => out.push('\n'),
                Some(',') => out.push(','),
                Some(';') => out.push(';'),
                Some('\\') => out.push('\\'),
                Some(other) => out.push(other),
                None => {}
            }
        } else {
            out.push(ch);
        }
    }
    out
}

fn fold_line(line: &str) -> String {
    if line.chars().count() <= 75 {
        return line.to_string();
    }
    let mut out = String::new();
    let mut count = 0usize;
    for ch in line.chars() {
        if count >= 74 {
            out.push_str("\r\n ");
            count = 0;
        }
        out.push(ch);
        count += 1;
    }
    out
}

fn push_line(lines: &mut Vec<String>, line: impl Into<String>) {
    lines.push(fold_line(&line.into()));
}

fn valid_color(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(|b| b.is_ascii_hexdigit())
}

fn write_dt_props(
    lines: &mut Vec<String>,
    prefix_start: &str,
    start_dt: NaiveDateTime,
    all_day: bool,
    duration: i64,
) {
    if all_day {
        let start_date = start_dt.date();
        let days = ((duration.max(0) + DAY_SECONDS - 1) / DAY_SECONDS).max(1);
        let end_date = start_date + Duration::days(days);
        push_line(
            lines,
            format!("{};VALUE=DATE:{}", prefix_start, ics_date(start_date.and_hms_opt(0, 0, 0).unwrap())),
        );
        push_line(
            lines,
            format!(
                "DTEND;VALUE=DATE:{}",
                ics_date(end_date.and_hms_opt(0, 0, 0).unwrap())
            ),
        );
    } else {
        let end_dt = start_dt + Duration::seconds(duration.max(60));
        push_line(lines, format!("{}:{}", prefix_start, ics_datetime(start_dt)));
        push_line(lines, format!("DTEND:{}", ics_datetime(end_dt)));
    }
}

fn write_alarm(lines: &mut Vec<String>, reminder_minutes: i64) {
    let trigger = if reminder_minutes <= 0 {
        "TRIGGER:PT0S".to_string()
    } else {
        format!("TRIGGER:-PT{}M", reminder_minutes)
    };
    push_line(lines, "BEGIN:VALARM");
    push_line(lines, "ACTION:DISPLAY");
    push_line(lines, "DESCRIPTION:Reminder");
    push_line(lines, trigger);
    push_line(lines, "END:VALARM");
}

fn write_master_vevent(lines: &mut Vec<String>, event: &EventRecord, dtstamp: &str) {
    let start_dt = parse_dt(&event.start).unwrap_or_else(|| {
        Local::now()
            .date_naive()
            .and_hms_opt(0, 0, 0)
            .unwrap()
    });
    let start_dt = if event.all_day {
        start_dt.date().and_hms_opt(0, 0, 0).unwrap()
    } else {
        start_dt
    };
    push_line(lines, "BEGIN:VEVENT");
    push_line(
        lines,
        format!(
            "UID:{}",
            if event.uid.trim().is_empty() {
                new_uid()
            } else {
                event.uid.clone()
            }
        ),
    );
    push_line(lines, format!("DTSTAMP:{}", dtstamp));
    write_dt_props(
        lines,
        "DTSTART",
        start_dt,
        event.all_day,
        event.duration,
    );
    push_line(lines, format!("SUMMARY:{}", escape_text(&event.name)));
    if !event.description.trim().is_empty() {
        push_line(
            lines,
            format!("DESCRIPTION:{}", escape_text(&event.description)),
        );
    }
    if !event.location.trim().is_empty() {
        push_line(
            lines,
            format!("LOCATION:{}", escape_text(&event.location)),
        );
    }
    if !event.rrule.trim().is_empty() {
        push_line(lines, format!("RRULE:{}", event.rrule.trim()));
    }
    let exdates: Vec<String> = event
        .exdates
        .iter()
        .filter_map(|s| parse_dt(s))
        .map(format_dt)
        .collect();
    if !exdates.is_empty() {
        if event.all_day {
            let values: Vec<String> = exdates
                .iter()
                .filter_map(|s| parse_dt(s))
                .map(|dt| ics_date(dt))
                .collect();
            push_line(
                lines,
                format!("EXDATE;VALUE=DATE:{}", values.join(",")),
            );
        } else {
            let values: Vec<String> = exdates
                .iter()
                .filter_map(|s| parse_dt(s))
                .map(ics_datetime)
                .collect();
            push_line(lines, format!("EXDATE:{}", values.join(",")));
        }
    }
    if valid_color(&event.color) {
        push_line(lines, format!("X-KAIROS-COLOR:{}", event.color));
    }
    if let Some(minutes) = event.reminder_minutes {
        write_alarm(lines, minutes);
    }
    push_line(lines, "END:VEVENT");
}

fn write_override_vevent(
    lines: &mut Vec<String>,
    master: &EventRecord,
    ov: &OverrideRecord,
    dtstamp: &str,
) {
    let occ_dt = match parse_dt(&ov.occurrence_start) {
        Some(dt) => dt,
        None => return,
    };
    push_line(lines, "BEGIN:VEVENT");
    push_line(
        lines,
        format!(
            "UID:{}",
            if master.uid.trim().is_empty() {
                new_uid()
            } else {
                master.uid.clone()
            }
        ),
    );
    push_line(lines, format!("DTSTAMP:{}", dtstamp));
    if master.all_day {
        push_line(
            lines,
            format!("RECURRENCE-ID;VALUE=DATE:{}", ics_date(occ_dt)),
        );
    } else {
        push_line(lines, format!("RECURRENCE-ID:{}", ics_datetime(occ_dt)));
    }

    let duration = if ov.duration > 0 {
        ov.duration
    } else {
        master.duration
    };
    let start_dt = if ov.cancelled {
        occ_dt
    } else {
        parse_dt(&ov.start).unwrap_or(occ_dt)
    };
    let all_day = if ov.cancelled {
        master.all_day
    } else {
        ov.all_day
    };
    let start_dt = if all_day {
        start_dt.date().and_hms_opt(0, 0, 0).unwrap()
    } else {
        start_dt
    };
    write_dt_props(lines, "DTSTART", start_dt, all_day, duration);
    if ov.cancelled {
        push_line(lines, "STATUS:CANCELLED");
        push_line(
            lines,
            format!(
                "SUMMARY:{}",
                escape_text(if ov.name.trim().is_empty() {
                    &master.name
                } else {
                    &ov.name
                })
            ),
        );
        push_line(lines, "END:VEVENT");
        return;
    }
    let summary = if ov.name.trim().is_empty() {
        &master.name
    } else {
        &ov.name
    };
    push_line(lines, format!("SUMMARY:{}", escape_text(summary)));
    if !ov.description.trim().is_empty() {
        push_line(
            lines,
            format!("DESCRIPTION:{}", escape_text(&ov.description)),
        );
    }
    if !ov.location.trim().is_empty() {
        push_line(
            lines,
            format!("LOCATION:{}", escape_text(&ov.location)),
        );
    }
    if valid_color(&ov.color) {
        push_line(lines, format!("X-KAIROS-COLOR:{}", ov.color));
    }
    if let Some(minutes) = ov.reminder_minutes.or(master.reminder_minutes) {
        write_alarm(lines, minutes);
    }
    push_line(lines, "END:VEVENT");
}

#[tauri::command]
pub fn export_ics(db_path: State<DbPath>, path: String) -> Result<usize, String> {
    let conn = open_db(&db_path.0)?;
    let events = load_events(&conn)?;
    let overrides = load_overrides(&conn)?;
    let dtstamp = Utc::now().format("%Y%m%dT%H%M%SZ").to_string();

    let mut lines: Vec<String> = Vec::new();
    push_line(&mut lines, "BEGIN:VCALENDAR");
    push_line(&mut lines, "VERSION:2.0");
    push_line(&mut lines, "PRODID:-//Kairos//Kairos Calendar//EN");
    push_line(&mut lines, "CALSCALE:GREGORIAN");
    push_line(&mut lines, "METHOD:PUBLISH");
    push_line(&mut lines, "X-WR-CALNAME:Kairos");

    for event in &events {
        write_master_vevent(&mut lines, event, &dtstamp);
    }
    for ov in &overrides {
        if let Some(master) = events.iter().find(|e| e.id == ov.event_id) {
            write_override_vevent(&mut lines, master, ov, &dtstamp);
        }
    }
    push_line(&mut lines, "END:VCALENDAR");

    let mut content = lines.join("\r\n");
    content.push_str("\r\n");
    std::fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(events.len())
}

#[derive(Debug, Clone)]
struct Prop {
    name: String,
    params: HashMap<String, String>,
    value: String,
}

fn parse_prop(line: &str) -> Option<Prop> {
    let colon = line.find(':')?;
    let head = &line[..colon];
    let value = line[colon + 1..].to_string();
    let mut parts = head.split(';');
    let name = parts.next()?.trim().to_uppercase();
    if name.is_empty() {
        return None;
    }
    let mut params = HashMap::new();
    for part in parts {
        if let Some((key, val)) = part.split_once('=') {
            params.insert(
                key.trim().to_uppercase(),
                val.trim().trim_matches('"').to_string(),
            );
        }
    }
    Some(Prop {
        name,
        params,
        value,
    })
}

fn unfold(content: &str) -> Vec<String> {
    let normalized = content.replace("\r\n", "\n").replace('\r', "\n");
    let mut lines: Vec<String> = Vec::new();
    for raw in normalized.split('\n') {
        if raw.starts_with(' ') || raw.starts_with('\t') {
            if let Some(last) = lines.last_mut() {
                last.push_str(&raw[1..]);
            }
        } else if !raw.is_empty() {
            lines.push(raw.to_string());
        }
    }
    lines
}

fn parse_ics_datetime(
    value: &str,
    value_param: Option<&str>,
) -> Option<(NaiveDateTime, bool)> {
    let raw = value.trim();
    if raw.is_empty() {
        return None;
    }
    let is_date_param = value_param
        .map(|v| v.trim().eq_ignore_ascii_case("DATE"))
        .unwrap_or(false);
    let digits_only = raw.len() == 8 && raw.chars().all(|c| c.is_ascii_digit());
    if is_date_param || digits_only {
        if raw.len() < 8 || !raw.is_char_boundary(8) {
            return None;
        }
        let date = NaiveDate::parse_from_str(&raw[..8], "%Y%m%d").ok()?;
        return Some((date.and_hms_opt(0, 0, 0)?, true));
    }
    if let Some(stripped) = raw.strip_suffix('Z') {
        let naive = NaiveDateTime::parse_from_str(stripped, "%Y%m%dT%H%M%S")
            .ok()
            .or_else(|| NaiveDateTime::parse_from_str(stripped, "%Y%m%dT%H%M").ok())?;
        let utc = DateTime::<Utc>::from_naive_utc_and_offset(naive, Utc);
        return Some((utc.with_timezone(&Local).naive_local(), false));
    }
    let naive = NaiveDateTime::parse_from_str(raw, "%Y%m%dT%H%M%S")
        .ok()
        .or_else(|| NaiveDateTime::parse_from_str(raw, "%Y%m%dT%H%M").ok())?;
    Some((naive, false))
}

fn parse_iso_duration_seconds(value: &str) -> Option<i64> {
    let raw = value.trim();
    let rest = raw
        .strip_prefix('-')
        .or_else(|| raw.strip_prefix('+'))
        .unwrap_or(raw);
    if !rest.starts_with('P') {
        return None;
    }
    let mut total: i64 = 0;
    let mut num = String::new();
    for ch in rest.chars().skip(1) {
        if ch == 'T' {
            num.clear();
            continue;
        }
        if ch.is_ascii_digit() {
            num.push(ch);
            continue;
        }
        let n: i64 = num.parse().ok()?;
        num.clear();
        match ch {
            'W' => total += n * 7 * 86400,
            'D' => total += n * 86400,
            'H' => total += n * 3600,
            'M' => total += n * 60,
            'S' => total += n,
            _ => {}
        }
    }
    Some(total)
}

fn parse_trigger_minutes(value: &str) -> Option<i64> {
    let raw = value.trim();
    if raw.is_empty() {
        return None;
    }
    // Absolute triggers (VALUE=DATE-TIME) are not supported; only durations.
    if raw.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false) {
        return None;
    }
    let seconds = parse_iso_duration_seconds(raw)?;
    let minutes = ((seconds.abs() + 30) / 60).clamp(0, MAX_REMINDER_MINUTES);
    Some(minutes)
}

#[derive(Debug, Clone)]
struct ParsedVEvent {
    uid: String,
    summary: String,
    description: String,
    location: String,
    color: String,
    start: NaiveDateTime,
    duration: i64,
    all_day: bool,
    rrule: String,
    exdates: Vec<String>,
    reminder_minutes: Option<i64>,
    recurrence_id: Option<String>,
    cancelled: bool,
}

fn parse_vevents(content: &str) -> Vec<ParsedVEvent> {
    let lines = unfold(content);
    let mut blocks: Vec<Vec<String>> = Vec::new();
    let mut current: Option<Vec<String>> = None;
    for line in lines {
        let trimmed = line.trim();
        if trimmed.eq_ignore_ascii_case("BEGIN:VEVENT") {
            current = Some(Vec::new());
        } else if trimmed.eq_ignore_ascii_case("END:VEVENT") {
            if let Some(block) = current.take() {
                blocks.push(block);
            }
        } else if let Some(block) = current.as_mut() {
            block.push(line);
        }
    }

    let mut parsed = Vec::new();
    for block in blocks {
        let mut uid = String::new();
        let mut summary = String::new();
        let mut description = String::new();
        let mut location = String::new();
        let mut color = String::new();
        let mut start: Option<(NaiveDateTime, bool)> = None;
        let mut end: Option<NaiveDateTime> = None;
        let mut duration_prop: Option<i64> = None;
        let mut rrule = String::new();
        let mut exdate_raw: Vec<(String, bool)> = Vec::new();
        let mut reminder_minutes: Option<i64> = None;
        let mut recurrence_id: Option<String> = None;
        let mut cancelled = false;
        let mut in_alarm = false;

        for line in &block {
            let trimmed = line.trim();
            if trimmed.eq_ignore_ascii_case("BEGIN:VALARM") {
                in_alarm = true;
                continue;
            }
            if trimmed.eq_ignore_ascii_case("END:VALARM") {
                in_alarm = false;
                continue;
            }
            let Some(prop) = parse_prop(line) else {
                continue;
            };
            if in_alarm {
                if prop.name == "TRIGGER" && reminder_minutes.is_none() {
                    reminder_minutes = parse_trigger_minutes(&prop.value);
                }
                continue;
            }
            match prop.name.as_str() {
                "BEGIN" | "END" => {}
                "UID" => uid = prop.value.trim().to_string(),
                "SUMMARY" => summary = unescape_text(prop.value.trim()),
                "DESCRIPTION" => description = unescape_text(prop.value.trim()),
                "LOCATION" => location = unescape_text(prop.value.trim()),
                "DTSTART" => {
                    if let Some(dt) = parse_ics_datetime(
                        &prop.value,
                        prop.params.get("VALUE").map(|s| s.as_str()),
                    ) {
                        start = Some(dt);
                    }
                }
                "DTEND" => {
                    if let Some((dt, _)) = parse_ics_datetime(
                        &prop.value,
                        prop.params.get("VALUE").map(|s| s.as_str()),
                    ) {
                        end = Some(dt);
                    }
                }
                "DURATION" => {
                    duration_prop = parse_iso_duration_seconds(&prop.value);
                }
                "RRULE" => {
                    let value = prop.value.trim().to_uppercase();
                    rrule = value
                        .strip_prefix("RRULE:")
                        .unwrap_or(&value)
                        .to_string();
                }
                "EXDATE" => {
                    let is_date = prop
                        .params
                        .get("VALUE")
                        .map(|v| v.eq_ignore_ascii_case("DATE"))
                        .unwrap_or(false);
                    for token in prop.value.split(',') {
                        exdate_raw.push((token.trim().to_string(), is_date));
                    }
                }
                "RECURRENCE-ID" => {
                    if let Some((dt, _)) = parse_ics_datetime(
                        &prop.value,
                        prop.params.get("VALUE").map(|s| s.as_str()),
                    ) {
                        recurrence_id = Some(format_dt(dt));
                    }
                }
                "STATUS" => {
                    cancelled = prop.value.trim().eq_ignore_ascii_case("CANCELLED");
                }
                "X-KAIROS-COLOR" => {
                    color = prop.value.trim().to_string();
                }
                _ => {}
            }
        }

        let all_day = start.map(|(_, ad)| ad).unwrap_or(false);
        let start_dt = match start.map(|(dt, _)| dt).or_else(|| {
            recurrence_id
                .as_ref()
                .and_then(|s| parse_dt(s))
        }) {
            Some(dt) => dt,
            None => continue,
        };
        let start_dt = if all_day {
            start_dt.date().and_hms_opt(0, 0, 0).unwrap()
        } else {
            start_dt
        };
        let mut duration = if let Some(end_dt) = end {
            (end_dt - start_dt).num_seconds()
        } else if let Some(d) = duration_prop {
            d
        } else if all_day {
            DAY_SECONDS
        } else {
            3600
        };
        if duration <= 0 {
            duration = if all_day { DAY_SECONDS } else { 3600 };
        }
        if all_day {
            let days = ((duration + DAY_SECONDS - 1) / DAY_SECONDS).max(1);
            duration = days * DAY_SECONDS;
        } else {
            duration = duration.max(60);
        }

        let exdates = exdate_raw
            .into_iter()
            .filter_map(|(token, is_date)| {
                parse_ics_datetime(
                    &token,
                    if is_date || all_day {
                        Some("DATE")
                    } else {
                        None
                    },
                )
                .map(|(dt, _)| format_dt(dt))
            })
            .collect::<Vec<_>>();

        parsed.push(ParsedVEvent {
            uid,
            summary,
            description,
            location,
            color,
            start: start_dt,
            duration,
            all_day,
            rrule,
            exdates,
            reminder_minutes,
            recurrence_id,
            cancelled,
        });
    }
    parsed
}

#[tauri::command]
pub fn import_ics(db_path: State<DbPath>, path: String) -> Result<ImportIcsResult, String> {
    let content = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let parsed = parse_vevents(&content);

    struct Group {
        master: Option<ParsedVEvent>,
        overrides: Vec<ParsedVEvent>,
    }

    let mut order: Vec<String> = Vec::new();
    let mut groups: HashMap<String, Group> = HashMap::new();
    for item in parsed {
        let uid = if item.uid.trim().is_empty() {
            new_uid()
        } else {
            item.uid.trim().to_string()
        };
        if item.recurrence_id.is_some() && item.uid.trim().is_empty() {
            continue;
        }
        let group = groups.entry(uid.clone()).or_insert_with(|| {
            order.push(uid.clone());
            Group {
                master: None,
                overrides: Vec::new(),
            }
        });
        if item.recurrence_id.is_some() {
            group.overrides.push(item);
        } else if group.master.is_none() {
            group.master = Some(item);
        }
    }

    let mut conn = open_db(&db_path.0)?;
    let existing_uids: HashSet<String> = {
        let mut stmt = conn
            .prepare("SELECT uid FROM events")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        rows.flatten().collect()
    };

    let mut events_imported = 0usize;
    let mut overrides_imported = 0usize;
    let mut skipped = 0usize;

    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for uid in order {
        let Some(group) = groups.remove(&uid) else {
            continue;
        };
        if existing_uids.contains(&uid) {
            let master_count = if group.master.is_some() { 1 } else { 0 };
            skipped += master_count + group.overrides.len();
            continue;
        }
        let Some(master) = group.master else {
            skipped += group.overrides.len();
            continue;
        };
        let name = if master.summary.trim().is_empty() {
            "Untitled event".to_string()
        } else {
            master.summary.trim().to_string()
        };
        let color = if valid_color(&master.color) {
            master.color.trim().to_string()
        } else {
            String::new()
        };
        let exdates_json =
            serde_json::to_string(&master.exdates).unwrap_or_else(|_| "[]".to_string());
        let rrule_upper = master.rrule.trim().to_uppercase();
        let rrule = rrule_upper
            .strip_prefix("RRULE:")
            .unwrap_or(&rrule_upper)
            .trim()
            .to_string();
        tx.execute(
            "INSERT INTO events (uid, name, description, location, color, start, duration, all_day, rrule, exdates, reminder_minutes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            rusqlite::params![
                uid,
                name,
                master.description.trim().to_string(),
                master.location.trim().to_string(),
                color,
                format_dt(master.start),
                master.duration,
                master.all_day as i64,
                rrule,
                exdates_json,
                master
                    .reminder_minutes
                    .map(|m| m.clamp(0, MAX_REMINDER_MINUTES))
            ],
        )
        .map_err(|e| e.to_string())?;
        let event_id = tx.last_insert_rowid();
        events_imported += 1;

        for ov in group.overrides {
            let Some(occ_start_str) = ov.recurrence_id.clone() else {
                continue;
            };
            let Some(occ_dt) = parse_dt(&occ_start_str) else {
                continue;
            };
            let ov_color = if valid_color(&ov.color) {
                ov.color.clone()
            } else {
                String::new()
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
                rusqlite::params![
                    event_id,
                    format_dt(occ_dt),
                    ov.cancelled as i64,
                    if ov.cancelled { String::new() } else { ov.summary.trim().to_string() },
                    if ov.cancelled { String::new() } else { ov.description.trim().to_string() },
                    if ov.cancelled { String::new() } else { ov.location.trim().to_string() },
                    if ov.cancelled { String::new() } else { ov_color },
                    format_dt(ov.start),
                    ov.duration,
                    ov.all_day as i64,
                    ov.reminder_minutes
                        .or(master.reminder_minutes)
                        .map(|m| m.clamp(0, MAX_REMINDER_MINUTES))
                ],
            );
            if result.is_ok() {
                overrides_imported += 1;
            }
        }
    }
    tx.commit().map_err(|e| e.to_string())?;

    Ok(ImportIcsResult {
        events_imported,
        overrides_imported,
        skipped,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:abc@test\r\nDTSTAMP:20270101T000000Z\r\nDTSTART;VALUE=DATE:20270101\r\nDTEND;VALUE=DATE:20270103\r\nSUMMARY:Team\\, Sync\r\nDESCRIPTION:Line one\\nLine two\r\nLOCATION:Room 1\r\nRRULE:FREQ=WEEKLY;BYDAY=FR\r\nEXDATE;VALUE=DATE:20270108\r\nX-KAIROS-COLOR:#3b82f6\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Reminder\r\nTRIGGER:-PT15M\r\nEND:VALARM\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:abc@test\r\nRECURRENCE-ID;VALUE=DATE:20270115\r\nDTSTART;VALUE=DATE:20270116\r\nDTEND;VALUE=DATE:20270117\r\nSUMMARY:Moved\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:abc@test\r\nRECURRENCE-ID;VALUE=DATE:20270122\r\nDTSTART;VALUE=DATE:20270122\r\nDTEND;VALUE=DATE:20270123\r\nSTATUS:CANCELLED\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

    #[test]
    fn parses_master_overrides_and_alarm() {
        let parsed = parse_vevents(SAMPLE);
        assert_eq!(parsed.len(), 3);
        let master = &parsed[0];
        assert_eq!(master.uid, "abc@test");
        assert_eq!(master.summary, "Team, Sync");
        assert_eq!(master.description, "Line one\nLine two");
        assert_eq!(master.location, "Room 1");
        assert_eq!(master.color, "#3b82f6");
        assert!(master.all_day);
        assert_eq!(master.start, parse_dt("2027-01-01T00:00:00").unwrap());
        assert_eq!(master.duration, 2 * DAY_SECONDS);
        assert_eq!(master.rrule, "FREQ=WEEKLY;BYDAY=FR");
        assert_eq!(master.exdates, vec!["2027-01-08T00:00:00".to_string()]);
        assert_eq!(master.reminder_minutes, Some(15));
        assert!(master.recurrence_id.is_none());

        let moved = &parsed[1];
        assert_eq!(moved.recurrence_id.as_deref(), Some("2027-01-15T00:00:00"));
        assert!(!moved.cancelled);
        assert_eq!(moved.start, parse_dt("2027-01-16T00:00:00").unwrap());
        assert_eq!(moved.duration, DAY_SECONDS);

        let cancelled = &parsed[2];
        assert_eq!(
            cancelled.recurrence_id.as_deref(),
            Some("2027-01-22T00:00:00")
        );
        assert!(cancelled.cancelled);
    }

    #[test]
    fn unfolding_joins_folded_lines() {
        let folded = "BEGIN:VEVENT\r\nUID:x\r\nSUMMARY:Hello\r\n World\r\nDTSTART:20270101T090000\r\nEND:VEVENT\r\n";
        let lines = unfold(folded);
        assert!(lines.iter().any(|line| line == "SUMMARY:HelloWorld"));
    }

    #[test]
    fn export_line_round_trips_through_parser() {
        let event = EventRecord {
            id: 1,
            uid: "roundtrip@test".into(),
            name: "Planning, review".into(),
            description: "Agenda\n- item 1\n- item 2".into(),
            location: "HQ; Floor 2".into(),
            color: "#ef4444".into(),
            start: "2027-03-04T09:30:00".into(),
            duration: 5400,
            all_day: false,
            rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=TH".into(),
            exdates: vec!["2027-03-18T09:30:00".into()],
            reminder_minutes: Some(30),
        };
        let mut lines = Vec::new();
        write_master_vevent(&mut lines, &event, "20270101T000000Z");
        let content = format!("BEGIN:VCALENDAR\r\n{}\r\nEND:VCALENDAR\r\n", lines.join("\r\n"));
        let parsed = parse_vevents(&content);
        assert_eq!(parsed.len(), 1);
        let p = &parsed[0];
        assert_eq!(p.uid, "roundtrip@test");
        assert_eq!(p.summary, "Planning, review");
        assert_eq!(p.description, "Agenda\n- item 1\n- item 2");
        assert_eq!(p.location, "HQ; Floor 2");
        assert_eq!(p.color, "#ef4444");
        assert_eq!(p.start, parse_dt("2027-03-04T09:30:00").unwrap());
        assert_eq!(p.duration, 5400);
        assert_eq!(p.rrule, "FREQ=WEEKLY;INTERVAL=2;BYDAY=TH");
        assert_eq!(p.exdates, vec!["2027-03-18T09:30:00".to_string()]);
        assert_eq!(p.reminder_minutes, Some(30));
    }

    #[test]
    fn short_date_value_does_not_panic() {
        assert!(parse_ics_datetime("2027", Some("DATE")).is_none());
    }
}
