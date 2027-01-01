use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, NaiveDateTime, Utc, Weekday};
use std::collections::{BTreeSet, HashMap, HashSet};
use tauri::State;

use crate::db::{
    format_dt, load_events, load_overrides, open_db, parse_dt, DbPath, EventRecord, Occurrence,
    OverrideRecord,
};

const MAX_OCCURRENCES: usize = 100_000;
const MAX_ITERATIONS: usize = 1_000_000;

#[derive(Clone, Copy, PartialEq, Debug)]
enum Freq {
    Daily,
    Weekly,
    Monthly,
    Yearly,
}

#[derive(Clone, Debug)]
pub struct Rule {
    freq: Freq,
    interval: i64,
    count: Option<i64>,
    until: Option<NaiveDateTime>,
    byday: Vec<(Option<i32>, Weekday)>,
    bymonthday: Vec<i32>,
    bymonth: Vec<u32>,
    wkst: Weekday,
}

fn parse_weekday(token: &str) -> Option<Weekday> {
    match token.trim().to_uppercase().as_str() {
        "MO" => Some(Weekday::Mon),
        "TU" => Some(Weekday::Tue),
        "WE" => Some(Weekday::Wed),
        "TH" => Some(Weekday::Thu),
        "FR" => Some(Weekday::Fri),
        "SA" => Some(Weekday::Sat),
        "SU" => Some(Weekday::Sun),
        _ => None,
    }
}

fn parse_until(value: &str) -> Option<NaiveDateTime> {
    let s = value.trim();
    if let Some(stripped) = s.strip_suffix('Z') {
        if let Ok(dt) = NaiveDateTime::parse_from_str(stripped, "%Y%m%dT%H%M%S") {
            let utc = DateTime::<Utc>::from_naive_utc_and_offset(dt, Utc);
            return Some(utc.with_timezone(&Local).naive_local());
        }
        if let Ok(date) = NaiveDate::parse_from_str(stripped, "%Y%m%d") {
            let dt = date.and_hms_opt(23, 59, 59)?;
            let utc = DateTime::<Utc>::from_naive_utc_and_offset(dt, Utc);
            return Some(utc.with_timezone(&Local).naive_local());
        }
        return None;
    }
    if let Ok(dt) = NaiveDateTime::parse_from_str(s, "%Y%m%dT%H%M%S") {
        return Some(dt);
    }
    if let Ok(dt) = NaiveDateTime::parse_from_str(s, "%Y%m%dT%H%M") {
        return Some(dt);
    }
    if let Ok(date) = NaiveDate::parse_from_str(s, "%Y%m%d") {
        return date.and_hms_opt(23, 59, 59);
    }
    None
}

pub fn parse_rrule(rrule: &str) -> Option<Rule> {
    let upper = rrule.trim().to_uppercase();
    let trimmed = upper.strip_prefix("RRULE:").unwrap_or(&upper).trim();
    if trimmed.is_empty() {
        return None;
    }
    let mut freq: Option<Freq> = None;
    let mut interval: i64 = 1;
    let mut count: Option<i64> = None;
    let mut until: Option<NaiveDateTime> = None;
    let mut byday: Vec<(Option<i32>, Weekday)> = Vec::new();
    let mut bymonthday: Vec<i32> = Vec::new();
    let mut bymonth: Vec<u32> = Vec::new();
    let mut wkst = Weekday::Mon;

    for part in trimmed.split(';') {
        let part = part.trim();
        if part.is_empty() {
            continue;
        }
        let (key, value) = match part.split_once('=') {
            Some(pair) => pair,
            None => continue,
        };
        let key = key.trim().to_uppercase();
        let value = value.trim();
        match key.as_str() {
            "FREQ" => {
                freq = match value.to_uppercase().as_str() {
                    "DAILY" => Some(Freq::Daily),
                    "WEEKLY" => Some(Freq::Weekly),
                    "MONTHLY" => Some(Freq::Monthly),
                    "YEARLY" => Some(Freq::Yearly),
                    _ => return None,
                };
            }
            "INTERVAL" => {
                if let Ok(v) = value.parse::<i64>() {
                    interval = v.clamp(1, 10_000);
                }
            }
            "COUNT" => {
                if let Ok(v) = value.parse::<i64>() {
                    count = Some(v.max(1));
                }
            }
            "UNTIL" => {
                until = parse_until(value);
            }
            "BYDAY" => {
                for token in value.split(',') {
                    let token = token.trim().to_uppercase();
                    if token.len() < 2 {
                        continue;
                    }
                    let (prefix, wd_part) = token.split_at(token.len() - 2);
                    if let Some(wd) = parse_weekday(wd_part) {
                        let ord = if prefix.is_empty() {
                            None
                        } else {
                            prefix.parse::<i32>().ok().filter(|n| *n != 0)
                        };
                        if prefix.is_empty() || ord.is_some() {
                            byday.push((ord, wd));
                        }
                    }
                }
            }
            "BYMONTHDAY" => {
                for token in value.split(',') {
                    if let Ok(v) = token.trim().parse::<i32>() {
                        if v != 0 && v.abs() <= 31 {
                            bymonthday.push(v);
                        }
                    }
                }
            }
            "BYMONTH" => {
                for token in value.split(',') {
                    if let Ok(v) = token.trim().parse::<u32>() {
                        if (1..=12).contains(&v) {
                            bymonth.push(v);
                        }
                    }
                }
            }
            "WKST" => {
                if let Some(wd) = parse_weekday(value) {
                    wkst = wd;
                }
            }
            _ => {}
        }
    }

    Some(Rule {
        freq: freq?,
        interval,
        count,
        until,
        byday,
        bymonthday,
        bymonth,
        wkst,
    })
}

fn is_leap_year(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

fn days_in_month(year: i32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap_year(year) {
                29
            } else {
                28
            }
        }
        _ => 30,
    }
}

fn resolve_month_day(md: i32, dim: u32) -> Option<u32> {
    if md > 0 {
        if (md as u32) <= dim {
            Some(md as u32)
        } else {
            None
        }
    } else if md < 0 {
        let day = dim as i64 + 1 + md as i64;
        if day >= 1 && day <= dim as i64 {
            Some(day as u32)
        } else {
            None
        }
    } else {
        None
    }
}

fn start_of_week(date: NaiveDate, wkst: Weekday) -> NaiveDate {
    let diff = (date.weekday().num_days_from_monday() + 7
        - wkst.num_days_from_monday())
        % 7;
    date - Duration::days(diff as i64)
}

fn byday_days_in_month(
    byday: &[(Option<i32>, Weekday)],
    year: i32,
    month: u32,
) -> BTreeSet<u32> {
    let dim = days_in_month(year, month);
    let mut set = BTreeSet::new();
    for (ord, wd) in byday {
        let matches: Vec<u32> = (1..=dim)
            .filter(|d| {
                NaiveDate::from_ymd_opt(year, month, *d)
                    .map(|date| date.weekday() == *wd)
                    .unwrap_or(false)
            })
            .collect();
        match ord {
            Some(o) if *o > 0 => {
                if let Some(day) = matches.get((*o - 1) as usize) {
                    set.insert(*day);
                }
            }
            Some(o) if *o < 0 => {
                let idx = matches.len() as i64 + *o as i64;
                if idx >= 0 {
                    if let Some(day) = matches.get(idx as usize) {
                        set.insert(*day);
                    }
                }
            }
            _ => {
                for d in matches {
                    set.insert(d);
                }
            }
        }
    }
    set
}

fn month_candidate_days(
    rule: &Rule,
    year: i32,
    month: u32,
    default_day: u32,
) -> Vec<u32> {
    let dim = days_in_month(year, month);
    if !rule.bymonthday.is_empty() {
        let mut set = BTreeSet::new();
        for md in &rule.bymonthday {
            if let Some(d) = resolve_month_day(*md, dim) {
                set.insert(d);
            }
        }
        if !rule.byday.is_empty() {
            let byday_days = byday_days_in_month(&rule.byday, year, month);
            return set.intersection(&byday_days).cloned().collect();
        }
        return set.into_iter().collect();
    }
    if !rule.byday.is_empty() {
        return byday_days_in_month(&rule.byday, year, month)
            .into_iter()
            .collect();
    }
    if default_day <= dim {
        vec![default_day]
    } else {
        Vec::new()
    }
}

fn monthday_matches(bymonthday: &[i32], date: NaiveDate) -> bool {
    let dim = days_in_month(date.year(), date.month());
    bymonthday.iter().any(|md| {
        resolve_month_day(*md, dim)
            .map(|d| d == date.day())
            .unwrap_or(false)
    })
}

fn daily_matches(rule: &Rule, date: NaiveDate) -> bool {
    if !rule.bymonth.is_empty() && !rule.bymonth.contains(&date.month()) {
        return false;
    }
    if !rule.bymonthday.is_empty() && !monthday_matches(&rule.bymonthday, date) {
        return false;
    }
    if !rule.byday.is_empty()
        && !rule.byday.iter().any(|(_, wd)| *wd == date.weekday())
    {
        return false;
    }
    true
}

fn push_candidate(
    rule: &Rule,
    cand: NaiveDateTime,
    stop: NaiveDateTime,
    generated: &mut i64,
    out: &mut Vec<NaiveDateTime>,
) -> bool {
    if let Some(until) = rule.until {
        if cand > until {
            return false;
        }
    }
    if cand >= stop {
        return false;
    }
    out.push(cand);
    *generated += 1;
    if let Some(count) = rule.count {
        if *generated >= count {
            return false;
        }
    }
    if out.len() >= MAX_OCCURRENCES {
        return false;
    }
    true
}

fn year_weekday_dates(year: i32, weekday: Weekday) -> Vec<NaiveDate> {
    let mut out = Vec::new();
    let mut date = match NaiveDate::from_ymd_opt(year, 1, 1) {
        Some(d) => d,
        None => return out,
    };
    let end = NaiveDate::from_ymd_opt(year, 12, 31);
    while let Some(end_date) = end {
        if date > end_date {
            break;
        }
        if date.weekday() == weekday {
            out.push(date);
        }
        date += Duration::days(1);
    }
    out
}

fn generate_candidates(
    rule: &Rule,
    dtstart: NaiveDateTime,
    stop: NaiveDateTime,
) -> Vec<NaiveDateTime> {
    let mut out = Vec::new();
    if stop <= dtstart {
        return out;
    }
    let interval = rule.interval.max(1);
    let time = dtstart.time();
    let mut generated: i64 = 0;

    match rule.freq {
        Freq::Daily => {
            let mut date = dtstart.date();
            let mut iter = 0usize;
            while iter < MAX_ITERATIONS {
                iter += 1;
                let cand = date.and_time(time);
                if cand >= stop {
                    break;
                }
                if cand >= dtstart && daily_matches(rule, date) {
                    if !push_candidate(rule, cand, stop, &mut generated, &mut out) {
                        break;
                    }
                }
                date += Duration::days(interval);
            }
        }
        Freq::Weekly => {
            let mut bydays: Vec<Weekday> = Vec::new();
            if rule.byday.is_empty() {
                bydays.push(dtstart.weekday());
            } else {
                for (_, wd) in &rule.byday {
                    if !bydays.contains(wd) {
                        bydays.push(*wd);
                    }
                }
            }
            let mut week_start = start_of_week(dtstart.date(), rule.wkst);
            let mut iter = 0usize;
            'weekly: while iter < MAX_ITERATIONS {
                iter += 1;
                if week_start > stop.date() + Duration::days(7) {
                    break;
                }
                for offset in 0..7 {
                    let date = week_start + Duration::days(offset);
                    let cand = date.and_time(time);
                    if cand >= stop {
                        break 'weekly;
                    }
                    if cand < dtstart {
                        continue;
                    }
                    if !bydays.contains(&date.weekday()) {
                        continue;
                    }
                    if !rule.bymonth.is_empty()
                        && !rule.bymonth.contains(&date.month())
                    {
                        continue;
                    }
                    if !rule.bymonthday.is_empty()
                        && !monthday_matches(&rule.bymonthday, date)
                    {
                        continue;
                    }
                    if !push_candidate(rule, cand, stop, &mut generated, &mut out) {
                        break 'weekly;
                    }
                }
                week_start += Duration::days(interval * 7);
            }
        }
        Freq::Monthly => {
            let mut year = dtstart.year();
            let mut month = dtstart.month() as i64;
            let mut iter = 0usize;
            'monthly: while iter < MAX_ITERATIONS {
                iter += 1;
                let y = year;
                let m = month as u32;
                let first = match NaiveDate::from_ymd_opt(y, m, 1) {
                    Some(d) => d,
                    None => break,
                };
                if first > stop.date() {
                    break;
                }
                if rule.bymonth.is_empty() || rule.bymonth.contains(&m) {
                    let days = month_candidate_days(rule, y, m, dtstart.day());
                    for day in days {
                        let date = match NaiveDate::from_ymd_opt(y, m, day) {
                            Some(d) => d,
                            None => continue,
                        };
                        let cand = date.and_time(time);
                        if cand >= stop {
                            break 'monthly;
                        }
                        if cand < dtstart {
                            continue;
                        }
                        if !push_candidate(rule, cand, stop, &mut generated, &mut out) {
                            break 'monthly;
                        }
                    }
                }
                month += interval;
                while month > 12 {
                    month -= 12;
                    year += 1;
                }
            }
        }
        Freq::Yearly => {
            let mut year = dtstart.year();
            let mut iter = 0usize;
            'yearly: while iter < MAX_ITERATIONS {
                iter += 1;
                let jan1 = match NaiveDate::from_ymd_opt(year, 1, 1) {
                    Some(d) => d,
                    None => break,
                };
                if jan1 > stop.date() {
                    break;
                }
                let dates: Vec<NaiveDate> = if !rule.bymonth.is_empty() {
                    let mut months = rule.bymonth.clone();
                    months.sort_unstable();
                    months.dedup();
                    let mut set = BTreeSet::new();
                    for month in months {
                        let days = month_candidate_days(rule, year, month, dtstart.day());
                        for day in days {
                            if let Some(nd) = NaiveDate::from_ymd_opt(year, month, day) {
                                set.insert(nd);
                            }
                        }
                    }
                    set.into_iter().collect()
                } else if !rule.bymonthday.is_empty() {
                    let month = dtstart.month();
                    let dim = days_in_month(year, month);
                    let byday_filter = if !rule.byday.is_empty() {
                        Some(byday_days_in_month(&rule.byday, year, month))
                    } else {
                        None
                    };
                    let mut set = BTreeSet::new();
                    for md in &rule.bymonthday {
                        if let Some(day) = resolve_month_day(*md, dim) {
                            if let Some(ref bys) = byday_filter {
                                if !bys.contains(&day) {
                                    continue;
                                }
                            }
                            if let Some(nd) = NaiveDate::from_ymd_opt(year, month, day) {
                                set.insert(nd);
                            }
                        }
                    }
                    set.into_iter().collect()
                } else if !rule.byday.is_empty() {
                    let mut set = BTreeSet::new();
                    for (ord, wd) in &rule.byday {
                        let dates = year_weekday_dates(year, *wd);
                        match ord {
                            Some(o) if *o > 0 => {
                                if let Some(d) = dates.get((*o - 1) as usize) {
                                    set.insert(*d);
                                }
                            }
                            Some(o) if *o < 0 => {
                                let idx = dates.len() as i64 + *o as i64;
                                if idx >= 0 && (idx as usize) < dates.len() {
                                    set.insert(dates[idx as usize]);
                                }
                            }
                            _ => {
                                for d in dates {
                                    set.insert(d);
                                }
                            }
                        }
                    }
                    set.into_iter().collect()
                } else {
                    let month = dtstart.month();
                    if dtstart.day() <= days_in_month(year, month) {
                        NaiveDate::from_ymd_opt(year, month, dtstart.day())
                            .into_iter()
                            .collect()
                    } else {
                        Vec::new()
                    }
                };

                for date in dates {
                    let cand = date.and_time(time);
                    if cand >= stop {
                        break 'yearly;
                    }
                    if cand < dtstart {
                        continue;
                    }
                    if !push_candidate(rule, cand, stop, &mut generated, &mut out) {
                        break 'yearly;
                    }
                }
                year += interval as i32;
            }
        }
    }

    out
}

fn override_map(
    overrides: &[OverrideRecord],
    event_id: i64,
) -> HashMap<String, &OverrideRecord> {
    let mut map = HashMap::new();
    for ov in overrides {
        if ov.event_id == event_id {
            if let Some(dt) = parse_dt(&ov.occurrence_start) {
                map.insert(format_dt(dt), ov);
            }
        }
    }
    map
}

fn occurrence_from_master(
    event: &EventRecord,
    start_dt: NaiveDateTime,
    original_key: String,
) -> Option<Occurrence> {
    let end = start_dt + Duration::seconds(event.duration.max(0));
    Some(Occurrence {
        occurrence_key: format!("{}:{}", event.id, original_key),
        event_id: event.id,
        uid: event.uid.clone(),
        name: event.name.clone(),
        description: event.description.clone(),
        location: event.location.clone(),
        color: event.color.clone(),
        start: format_dt(start_dt),
        end: format_dt(end),
        duration: event.duration,
        all_day: event.all_day,
        recurring: true,
        original_start: Some(original_key),
        master_start: event.start.clone(),
        reminder_minutes: event.reminder_minutes,
        rrule: event.rrule.clone(),
    })
}

fn occurrence_from_override(
    event: &EventRecord,
    ov: &OverrideRecord,
    original_key: String,
    fallback_start: NaiveDateTime,
) -> Option<Occurrence> {
    if ov.cancelled {
        return None;
    }
    let start_dt = parse_dt(&ov.start).unwrap_or(fallback_start);
    let duration = if ov.duration > 0 {
        ov.duration
    } else {
        event.duration
    };
    let end = start_dt + Duration::seconds(duration.max(0));
    Some(Occurrence {
        occurrence_key: format!("{}:{}", event.id, original_key),
        event_id: event.id,
        uid: event.uid.clone(),
        name: if ov.name.trim().is_empty() {
            event.name.clone()
        } else {
            ov.name.clone()
        },
        description: if ov.description.is_empty() {
            event.description.clone()
        } else {
            ov.description.clone()
        },
        location: if ov.location.is_empty() {
            event.location.clone()
        } else {
            ov.location.clone()
        },
        color: if ov.color.is_empty() {
            event.color.clone()
        } else {
            ov.color.clone()
        },
        start: format_dt(start_dt),
        end: format_dt(end),
        duration,
        all_day: ov.all_day,
        recurring: true,
        original_start: Some(original_key),
        master_start: event.start.clone(),
        reminder_minutes: ov.reminder_minutes.or(event.reminder_minutes),
        rrule: event.rrule.clone(),
    })
}

pub fn expand_event(
    event: &EventRecord,
    overrides: &[OverrideRecord],
    range_start: NaiveDateTime,
    range_end: NaiveDateTime,
) -> Vec<Occurrence> {
    let mut out = Vec::new();
    let start_dt = match parse_dt(&event.start) {
        Some(dt) => dt,
        None => return out,
    };
    let duration = event.duration.max(0);

    let rule = if event.rrule.trim().is_empty() {
        None
    } else {
        parse_rrule(&event.rrule)
    };

    let Some(rule) = rule else {
        let end_dt = start_dt + Duration::seconds(duration);
        if start_dt < range_end && end_dt > range_start {
            let key = format_dt(start_dt);
            out.push(Occurrence {
                occurrence_key: format!("{}:{}", event.id, key),
                event_id: event.id,
                uid: event.uid.clone(),
                name: event.name.clone(),
                description: event.description.clone(),
                location: event.location.clone(),
                color: event.color.clone(),
                start: event.start.clone(),
                end: format_dt(end_dt),
                duration: event.duration,
                all_day: event.all_day,
                recurring: false,
                original_start: None,
                master_start: event.start.clone(),
                reminder_minutes: event.reminder_minutes,
                rrule: String::new(),
            });
        }
        return out;
    };

    let exdates: HashSet<String> = event
        .exdates
        .iter()
        .filter_map(|s| parse_dt(s))
        .map(format_dt)
        .collect();
    let overrides_by_key = override_map(overrides, event.id);
    let candidates = generate_candidates(&rule, start_dt, range_end);

    for cand in candidates {
        let key = format_dt(cand);
        if exdates.contains(&key) {
            continue;
        }
        if let Some(ov) = overrides_by_key.get(&key) {
            if let Some(occ) = occurrence_from_override(event, ov, key.clone(), cand) {
                let occ_start = match parse_dt(&occ.start) {
                    Some(dt) => dt,
                    None => continue,
                };
                let occ_end = occ_start + Duration::seconds(occ.duration.max(0));
                if occ_start < range_end && occ_end > range_start {
                    out.push(occ);
                }
            }
            continue;
        }
        let end_dt = cand + Duration::seconds(duration);
        if cand < range_end && end_dt > range_start {
            if let Some(occ) = occurrence_from_master(event, cand, key) {
                out.push(occ);
            }
        }
    }

    // An occurrence may have been moved into this range from an original date
    // that lies beyond `range_end`, so candidate generation would not have
    // reached it. Include those overrides explicitly when their new time
    // overlaps the requested range.
    for (key, ov) in &overrides_by_key {
        let Some(occ_dt) = parse_dt(key) else {
            continue;
        };
        if occ_dt < range_end {
            continue;
        }
        if let Some(occ) = occurrence_from_override(event, ov, key.clone(), occ_dt) {
            let occ_start = match parse_dt(&occ.start) {
                Some(dt) => dt,
                None => continue,
            };
            let occ_end = occ_start + Duration::seconds(occ.duration.max(0));
            if occ_start < range_end && occ_end > range_start {
                out.push(occ);
            }
        }
    }

    out.sort_by(|a, b| {
        a.start
            .cmp(&b.start)
            .then(a.end.cmp(&b.end))
            .then(a.event_id.cmp(&b.event_id))
    });

    out
}

#[tauri::command]
pub fn get_occurrences(
    db_path: State<DbPath>,
    range_start: String,
    range_end: String,
) -> Result<Vec<Occurrence>, String> {
    let range_start =
        parse_dt(&range_start).ok_or_else(|| "Invalid range start".to_string())?;
    let range_end = parse_dt(&range_end).ok_or_else(|| "Invalid range end".to_string())?;
    if range_end <= range_start {
        return Ok(Vec::new());
    }
    let conn = open_db(&db_path.0)?;
    let events = load_events(&conn)?;
    let overrides = load_overrides(&conn)?;
    let mut result: Vec<Occurrence> = Vec::new();
    for event in &events {
        let mut occurrences = expand_event(event, &overrides, range_start, range_end);
        result.append(&mut occurrences);
    }
    result.sort_by(|a, b| {
        a.start
            .cmp(&b.start)
            .then(a.end.cmp(&b.end))
            .then(a.event_id.cmp(&b.event_id))
    });
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(start: &str, duration: i64, rrule: &str) -> EventRecord {
        EventRecord {
            id: 1,
            uid: "test".into(),
            name: "Test".into(),
            description: String::new(),
            location: String::new(),
            color: String::new(),
            start: start.into(),
            duration,
            all_day: false,
            rrule: rrule.into(),
            exdates: Vec::new(),
            reminder_minutes: None,
        }
    }

    fn starts(event: &EventRecord, overrides: &[OverrideRecord], rs: &str, re: &str) -> Vec<String> {
        let rs = parse_dt(rs).unwrap();
        let re = parse_dt(re).unwrap();
        expand_event(event, overrides, rs, re)
            .into_iter()
            .map(|o| o.start)
            .collect()
    }

    #[test]
    fn daily_count() {
        let ev = event("2027-01-01T09:00:00", 3600, "FREQ=DAILY;COUNT=3");
        assert_eq!(
            starts(&ev, &[], "2027-01-01T00:00:00", "2027-01-10T00:00:00"),
            vec![
                "2027-01-01T09:00:00",
                "2027-01-02T09:00:00",
                "2027-01-03T09:00:00"
            ]
        );
    }

    #[test]
    fn daily_interval_and_until() {
        let ev = event(
            "2027-01-01T09:00:00",
            3600,
            "FREQ=DAILY;INTERVAL=2;UNTIL=20270106",
        );
        assert_eq!(
            starts(&ev, &[], "2027-01-01T00:00:00", "2027-01-20T00:00:00"),
            vec![
                "2027-01-01T09:00:00",
                "2027-01-03T09:00:00",
                "2027-01-05T09:00:00"
            ]
        );
    }

    #[test]
    fn weekly_byday() {
        // 2027-01-01 is a Friday.
        let ev = event("2027-01-01T09:00:00", 3600, "FREQ=WEEKLY;BYDAY=MO,WE,FR");
        assert_eq!(
            starts(&ev, &[], "2027-01-01T00:00:00", "2027-01-15T00:00:00"),
            vec![
                "2027-01-01T09:00:00",
                "2027-01-04T09:00:00",
                "2027-01-06T09:00:00",
                "2027-01-08T09:00:00",
                "2027-01-11T09:00:00",
                "2027-01-13T09:00:00"
            ]
        );
    }

    #[test]
    fn monthly_nth_weekday() {
        // 2027-01-05 is the first Tuesday.
        let ev = event("2027-01-05T10:00:00", 3600, "FREQ=MONTHLY;BYDAY=1TU");
        assert_eq!(
            starts(&ev, &[], "2027-01-01T00:00:00", "2027-04-01T00:00:00"),
            vec![
                "2027-01-05T10:00:00",
                "2027-02-02T10:00:00",
                "2027-03-02T10:00:00"
            ]
        );
    }

    #[test]
    fn monthly_day_31_skips_short_months() {
        let ev = event("2027-01-31T10:00:00", 3600, "FREQ=MONTHLY;BYMONTHDAY=31");
        assert_eq!(
            starts(&ev, &[], "2027-01-01T00:00:00", "2027-05-01T00:00:00"),
            vec!["2027-01-31T10:00:00", "2027-03-31T10:00:00"]
        );
    }

    #[test]
    fn yearly_leap_day() {
        let ev = event(
            "2024-02-29T10:00:00",
            3600,
            "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29",
        );
        assert_eq!(
            starts(&ev, &[], "2024-01-01T00:00:00", "2033-01-01T00:00:00"),
            vec![
                "2024-02-29T10:00:00",
                "2028-02-29T10:00:00",
                "2032-02-29T10:00:00"
            ]
        );
    }

    #[test]
    fn exdates_and_cancelled_overrides() {
        let mut ev = event("2027-01-01T09:00:00", 3600, "FREQ=DAILY");
        ev.exdates = vec!["2027-01-02T09:00:00".into()];
        let ov = OverrideRecord {
            id: 1,
            event_id: 1,
            occurrence_start: "2027-01-03T09:00:00".into(),
            cancelled: true,
            name: String::new(),
            description: String::new(),
            location: String::new(),
            color: String::new(),
            start: String::new(),
            duration: 0,
            all_day: false,
            reminder_minutes: None,
        };
        assert_eq!(
            starts(&ev, &[ov], "2027-01-01T00:00:00", "2027-01-05T00:00:00"),
            vec!["2027-01-01T09:00:00", "2027-01-04T09:00:00"]
        );
    }

    #[test]
    fn override_moved_from_outside_range_is_included() {
        let ev = event("2027-01-01T09:00:00", 3600, "FREQ=DAILY");
        let ov = OverrideRecord {
            id: 1,
            event_id: 1,
            occurrence_start: "2027-01-20T09:00:00".into(),
            cancelled: false,
            name: "Moved".into(),
            description: String::new(),
            location: String::new(),
            color: String::new(),
            start: "2027-01-02T15:00:00".into(),
            duration: 3600,
            all_day: false,
            reminder_minutes: None,
        };
        assert_eq!(
            starts(&ev, &[ov], "2027-01-01T00:00:00", "2027-01-05T00:00:00"),
            vec![
                "2027-01-01T09:00:00",
                "2027-01-02T09:00:00",
                "2027-01-02T15:00:00",
                "2027-01-03T09:00:00",
                "2027-01-04T09:00:00"
            ]
        );
    }

    #[test]
    fn override_moved_before_range_end_within_range() {
        let ev = event("2027-01-01T09:00:00", 3600, "FREQ=DAILY");
        let ov = OverrideRecord {
            id: 1,
            event_id: 1,
            occurrence_start: "2027-01-02T09:00:00".into(),
            cancelled: false,
            name: "Moved".into(),
            description: String::new(),
            location: String::new(),
            color: String::new(),
            start: "2027-01-02T15:00:00".into(),
            duration: 7200,
            all_day: false,
            reminder_minutes: None,
        };
        let out = starts(&ev, &[ov], "2027-01-01T00:00:00", "2027-01-04T00:00:00");
        assert_eq!(
            out,
            vec![
                "2027-01-01T09:00:00",
                "2027-01-02T15:00:00",
                "2027-01-03T09:00:00"
            ]
        );
    }
}
