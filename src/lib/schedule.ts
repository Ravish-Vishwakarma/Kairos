export interface Occurrence {
  occurrenceKey: string;
  eventId: number;
  uid: string;
  name: string;
  description: string;
  location: string;
  color: string;
  start: string; // local ISO "YYYY-MM-DDTHH:MM:SS"
  end: string;
  duration: number; // seconds
  allDay: boolean;
  recurring: boolean;
  originalStart: string | null;
  masterStart: string;
  reminderMinutes: number | null;
  rrule: string;
}

export interface EventRecord {
  id: number;
  uid: string;
  name: string;
  description: string;
  location: string;
  color: string;
  start: string;
  duration: number;
  allDay: boolean;
  rrule: string;
  exdates: string[];
  reminderMinutes: number | null;
}

export interface EventInput {
  name: string;
  description: string;
  location: string;
  color: string;
  start: string;
  duration: number;
  allDay: boolean;
  rrule: string;
  reminderMinutes: number | null;
}

export const DAY_SECONDS = 86_400;
export const DAY_MS = 86_400_000;
export const HOUR_HEIGHT = 64; // px per hour
export const SNAP_MINUTES = 15;
export const MIN_DURATION_MINUTES = 15;

export const COLORS = [
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#06b6d4",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#14b8a6",
  "#f43f5e",
  "#d946ef",
  "#10b981",
  "#f59e0b",
  "#6366f1",
  "#84cc16",
];

export const DEFAULT_COLOR = "#3b82f6";

export function getEventColor(occ: { color: string; eventId: number }): string {
  if (occ.color && /^#[0-9a-fA-F]{6}$/.test(occ.color)) return occ.color;
  return COLORS[Math.abs(occ.eventId) % COLORS.length];
}

/** Picks dark or light text depending on the background luminance. */
export function getTextColor(hex: string): string {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? "#1c1917" : "#ffffff";
}

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function endOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

export function addDays(date: Date, days: number): Date {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + days,
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
  );
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function endOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999);
}

export function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

export function startOfWeek(date: Date, weekStartsOn = 0): Date {
  const day = date.getDay();
  const diff = (day - weekStartsOn + 7) % 7;
  return addDays(startOfDay(date), -diff);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function isSameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function toLocalIso(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function parseLocal(iso: string): Date {
  const [datePart, timePart = "00:00:00"] = iso.split("T");
  const [y, m, d] = datePart.split("-").map(Number);
  const [hh, mm, ss] = timePart.split(":").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, ss || 0);
}

export function dateTimeWithMinutes(date: Date, minutes: number): Date {
  const base = startOfDay(date);
  return new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    0,
    minutes,
    0,
    0,
  );
}

/** e.g. "2:32:05 PM" */
export function formatClock(date: Date): string {
  const h = date.getHours();
  const m = date.getMinutes();
  const s = date.getSeconds();
  const suffix = h >= 12 ? "PM" : "AM";
  const displayHour = h % 12 === 0 ? 12 : h % 12;
  return `${displayHour}:${pad2(m)}:${pad2(s)} ${suffix}`;
}

/** e.g. "9:00 AM", "12:30 PM" */
export function formatTime(date: Date): string {
  const h = date.getHours();
  const m = date.getMinutes();
  const suffix = h >= 12 ? "PM" : "AM";
  const displayHour = h % 12 === 0 ? 12 : h % 12;
  return `${displayHour}:${pad2(m)} ${suffix}`;
}

/** e.g. "9:00 AM – 10:30 AM", or includes dates across multiple days. */
export function formatTimeRange(start: Date, end: Date): string {
  if (isSameDay(start, end)) {
    return `${formatTime(start)} – ${formatTime(end)}`;
  }
  const startLabel = `${formatMonthShort(start)} ${start.getDate()}, ${formatTime(start)}`;
  const endLabel = `${formatMonthShort(end)} ${end.getDate()}, ${formatTime(end)}`;
  return `${startLabel} – ${endLabel}`;
}

/** e.g. "9a", "9:30a", "12p" */
export function formatTimeCompact(date: Date): string {
  const h = date.getHours();
  const m = date.getMinutes();
  const displayHour = h % 12 === 0 ? 12 : h % 12;
  return `${displayHour}${m === 0 ? "" : `:${pad2(m)}`}${h >= 12 ? "p" : "a"}`;
}

/** e.g. "12 AM", "1 PM" for the time gutter. */
export function formatHourLabel(hour: number): string {
  const suffix = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour} ${suffix}`;
}

/** e.g. "1h 25m", "45m" */
export function formatDuration(seconds: number): string {
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  return `${minutes}m`;
}

/** e.g. "0:24:15" for the compact widget countdown. */
export function formatRemaining(seconds: number): string {
  const clamped = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  return `${h}:${pad2(m)}:${pad2(s)}`;
}

export function formatMonthYear(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

export function formatMonthShort(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "short" });
}

export function formatFullDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function formatLongDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export function formatShortWeekday(date: Date): string {
  return date.toLocaleDateString("en-US", { weekday: "short" });
}

export function formatLongWeekday(date: Date): string {
  return date.toLocaleDateString("en-US", { weekday: "long" });
}

export function formatWeekRange(start: Date, end: Date): string {
  // end is exclusive
  const last = addDays(end, -1);
  if (isSameMonth(start, last)) {
    if (start.getFullYear() === last.getFullYear()) {
      return `${formatMonthShort(start)} ${start.getDate()} – ${last.getDate()}, ${start.getFullYear()}`;
    }
  }
  if (start.getFullYear() === last.getFullYear()) {
    return `${formatMonthShort(start)} ${start.getDate()} – ${formatMonthShort(last)} ${last.getDate()}, ${start.getFullYear()}`;
  }
  return `${formatMonthShort(start)} ${start.getDate()}, ${start.getFullYear()} – ${formatMonthShort(last)} ${last.getDate()}, ${last.getFullYear()}`;
}

export function describeReminder(minutes: number | null): string {
  if (minutes === null) return "No reminder";
  if (minutes === 0) return "At start time";
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return `${days} day${days === 1 ? "" : "s"} before`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} hour${hours === 1 ? "" : "s"} before`;
  }
  return `${minutes} minute${minutes === 1 ? "" : "s"} before`;
}

/** Occurrences (all types) that overlap the given calendar day. */
export function occurrencesForDay(
  occurrences: Occurrence[],
  day: Date,
): Occurrence[] {
  const dayStart = startOfDay(day).getTime();
  const dayEnd = dayStart + DAY_MS;
  return occurrences
    .filter((occ) => {
      const start = parseLocal(occ.start).getTime();
      const end = parseLocal(occ.end).getTime();
      return start < dayEnd && end > dayStart;
    })
    .sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      const diff = parseLocal(a.start).getTime() - parseLocal(b.start).getTime();
      if (diff !== 0) return diff;
      return a.eventId - b.eventId;
    });
}

export interface DaySegment {
  occurrence: Occurrence;
  startMinutes: number;
  endMinutes: number;
  lane: number;
  lanes: number;
}

/** Positions non-all-day events within a single day column, side-by-side on overlap. */
export function layoutDayOccurrences(
  occurrences: Occurrence[],
  day: Date,
): DaySegment[] {
  const dayStart = startOfDay(day).getTime();
  const dayEnd = dayStart + DAY_MS;
  const items: { occ: Occurrence; startMinutes: number; endMinutes: number }[] =
    [];

  for (const occ of occurrences) {
    if (occ.allDay) continue;
    const start = parseLocal(occ.start).getTime();
    const end = parseLocal(occ.end).getTime();
    if (start >= dayEnd || end <= dayStart) continue;
    const startMinutes = Math.max(0, (Math.max(start, dayStart) - dayStart) / 60000);
    const endMinutes = Math.min(1440, (Math.min(end, dayEnd) - dayStart) / 60000);
    if (endMinutes <= startMinutes) continue;
    items.push({ occ, startMinutes, endMinutes });
  }

  items.sort(
    (a, b) =>
      a.startMinutes - b.startMinutes ||
      b.endMinutes - a.endMinutes ||
      a.occ.eventId - b.occ.eventId,
  );

  const result: DaySegment[] = [];
  let cluster: typeof items = [];
  let clusterEnd = -1;

  const flush = () => {
    if (cluster.length === 0) return;
    const laneEnds: number[] = [];
    const assigned = cluster.map((item) => {
      let lane = laneEnds.findIndex((end) => end <= item.startMinutes);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(item.endMinutes);
      } else {
        laneEnds[lane] = item.endMinutes;
      }
      return { ...item, lane };
    });
    const lanes = laneEnds.length;
    for (const item of assigned) {
      result.push({
        occurrence: item.occ,
        startMinutes: item.startMinutes,
        endMinutes: item.endMinutes,
        lane: item.lane,
        lanes,
      });
    }
    cluster = [];
    clusterEnd = -1;
  };

  for (const item of items) {
    if (cluster.length > 0 && item.startMinutes >= clusterEnd) {
      flush();
    }
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.endMinutes);
  }
  flush();
  return result;
}

/** All-day occurrences overlapping a given day. */
export function allDayOccurrencesForDay(
  occurrences: Occurrence[],
  day: Date,
): Occurrence[] {
  return occurrencesForDay(occurrences, day).filter((occ) => occ.allDay);
}
