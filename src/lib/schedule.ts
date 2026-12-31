export interface ScheduleEvent {
  id: number;
  name: string;
  description: string;
  start: number; // seconds from midnight
  duration: number; // seconds
}

export const DAY_SECONDS = 86_400;
export const HOUR_HEIGHT = 64; // px per hour
export const SNAP_SECONDS = 15 * 60; // 15-minute grid
export const MIN_DURATION = 15 * 60;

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

export function getColor(id: number): string {
  return COLORS[id % COLORS.length];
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

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function nowSeconds(date: Date = new Date()): number {
  return date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
}

export function snapDown(seconds: number, step: number = SNAP_SECONDS): number {
  return Math.floor(seconds / step) * step;
}

export function snapNearest(seconds: number, step: number = SNAP_SECONDS): number {
  return Math.round(seconds / step) * step;
}

/** e.g. "9:00 AM", "12:30 PM" */
export function formatTime(seconds: number): string {
  const totalMinutes = Math.floor(seconds / 60);
  const hour = Math.floor(totalMinutes / 60) % 24;
  const minute = totalMinutes % 60;
  const suffix = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:${String(minute).padStart(2, "0")} ${suffix}`;
}

/** e.g. "12 AM", "1 PM" for the left gutter. */
export function formatHourLabel(hour: number): string {
  const suffix = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour} ${suffix}`;
}

export function formatTimeRange(start: number, duration: number): string {
  return `${formatTime(start)} – ${formatTime(start + duration)}`;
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
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** e.g. "2:32:05 PM" */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds)) % DAY_SECONDS;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const suffix = h >= 12 ? "PM" : "AM";
  const displayHour = h % 12 === 0 ? 12 : h % 12;
  return `${displayHour}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")} ${suffix}`;
}

export interface EventLayout {
  event: ScheduleEvent;
  lane: number;
  lanes: number;
}

/** Gives overlapping events side-by-side lanes. */
export function layoutEvents(events: ScheduleEvent[]): EventLayout[] {
  const sorted = [...events].sort(
    (a, b) => a.start - b.start || b.duration - a.duration || a.id - b.id,
  );
  const result: EventLayout[] = [];
  let cluster: ScheduleEvent[] = [];
  let clusterEnd = -1;

  const flush = () => {
    if (cluster.length === 0) return;
    const laneEnds: number[] = [];
    const assigned = cluster.map((event) => {
      let lane = laneEnds.findIndex((end) => end <= event.start);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(event.start + event.duration);
      } else {
        laneEnds[lane] = event.start + event.duration;
      }
      return { event, lane };
    });
    const lanes = laneEnds.length;
    for (const item of assigned) {
      result.push({ ...item, lanes });
    }
    cluster = [];
    clusterEnd = -1;
  };

  for (const event of sorted) {
    if (cluster.length > 0 && event.start >= clusterEnd) {
      flush();
    }
    cluster.push(event);
    clusterEnd = Math.max(clusterEnd, event.start + event.duration);
  }
  flush();
  return result;
}
