import { daysInMonth } from "./schedule";

export type RepeatFreq = "none" | "daily" | "weekly" | "monthly" | "yearly";

export interface RepeatForm {
  freq: RepeatFreq;
  interval: number;
  weekdays: number[]; // 0 = Sunday .. 6 = Saturday
  monthlyMode: "dayOfMonth" | "nthWeekday";
  monthlyDay: number;
  monthlyOrdinal: number; // 1..4 or -1 (last)
  monthlyWeekday: number; // 0..6
  yearlyMonth: number; // 1..12
  yearlyDay: number;
  endMode: "never" | "until" | "count";
  untilDate: string; // "YYYY-MM-DD"
  count: number;
}

/** JS getDay() index -> ICS weekday code. */
export const ICS_WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

export const WEEKDAY_FULL = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export const WEEKDAY_SHORT = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const ORDINAL_WORDS: Record<number, string> = {
  1: "first",
  2: "second",
  3: "third",
  4: "fourth",
  5: "fifth",
  "-1": "last",
};

function suggestOrdinal(date: Date): number {
  const dim = daysInMonth(date.getFullYear(), date.getMonth());
  const n = Math.floor((date.getDate() - 1) / 7) + 1;
  let total = 0;
  for (let d = 1; d <= dim; d++) {
    if (new Date(date.getFullYear(), date.getMonth(), d).getDay() === date.getDay()) {
      total++;
    }
  }
  if (n === total) return -1;
  return Math.min(n, 4);
}

export function defaultRepeatForm(start: Date): RepeatForm {
  return {
    freq: "none",
    interval: 1,
    weekdays: [start.getDay()],
    monthlyMode: "dayOfMonth",
    monthlyDay: start.getDate(),
    monthlyOrdinal: suggestOrdinal(start),
    monthlyWeekday: start.getDay(),
    yearlyMonth: start.getMonth() + 1,
    yearlyDay: start.getDate(),
    endMode: "never",
    untilDate: "",
    count: 1,
  };
}

export function buildRRule(form: RepeatForm): string {
  if (form.freq === "none") return "";
  const parts: string[] = [];
  const interval = Math.max(1, Math.floor(form.interval || 1));

  switch (form.freq) {
    case "daily":
      parts.push("FREQ=DAILY");
      if (interval > 1) parts.push(`INTERVAL=${interval}`);
      break;
    case "weekly": {
      parts.push("FREQ=WEEKLY");
      if (interval > 1) parts.push(`INTERVAL=${interval}`);
      const selected = new Set(form.weekdays);
      const ordered = [1, 2, 3, 4, 5, 6, 0].filter((d) => selected.has(d));
      if (ordered.length > 0) {
        parts.push(`BYDAY=${ordered.map((d) => ICS_WEEKDAYS[d]).join(",")}`);
      }
      break;
    }
    case "monthly": {
      parts.push("FREQ=MONTHLY");
      if (interval > 1) parts.push(`INTERVAL=${interval}`);
      if (form.monthlyMode === "nthWeekday") {
        const wd = ICS_WEEKDAYS[form.monthlyWeekday];
        parts.push(`BYDAY=${form.monthlyOrdinal}${wd}`);
      } else {
        parts.push(`BYMONTHDAY=${Math.min(31, Math.max(1, Math.floor(form.monthlyDay || 1)))}`);
      }
      break;
    }
    case "yearly": {
      parts.push("FREQ=YEARLY");
      if (interval > 1) parts.push(`INTERVAL=${interval}`);
      parts.push(`BYMONTH=${Math.min(12, Math.max(1, Math.floor(form.yearlyMonth || 1)))}`);
      parts.push(`BYMONTHDAY=${Math.min(31, Math.max(1, Math.floor(form.yearlyDay || 1)))}`);
      break;
    }
  }

  if (form.endMode === "count") {
    parts.push(`COUNT=${Math.max(1, Math.floor(form.count || 1))}`);
  } else if (form.endMode === "until" && form.untilDate) {
    parts.push(`UNTIL=${form.untilDate.replace(/-/g, "")}`);
  }
  return parts.join(";");
}

export function parseRRule(rrule: string, start: Date): RepeatForm {
  const form = defaultRepeatForm(start);
  const trimmed = rrule.trim().replace(/^RRULE:/i, "");
  if (!trimmed) return form;

  const map: Record<string, string> = {};
  for (const part of trimmed.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim().toUpperCase();
    const value = part.slice(idx + 1).trim();
    if (key) map[key] = value;
  }

  const freq = (map.FREQ || "").toUpperCase();
  if (freq === "DAILY") form.freq = "daily";
  else if (freq === "WEEKLY") form.freq = "weekly";
  else if (freq === "MONTHLY") form.freq = "monthly";
  else if (freq === "YEARLY") form.freq = "yearly";
  else return form;

  form.interval = Math.max(1, parseInt(map.INTERVAL || "1", 10) || 1);

  if (map.BYDAY) {
    const days: number[] = [];
    for (const token of map.BYDAY.split(",")) {
      const match = /^([+-]?\d+)?([A-Za-z]{2})$/.exec(token.trim());
      if (!match) continue;
      const idx = ICS_WEEKDAYS.indexOf(match[2].toUpperCase());
      if (idx < 0) continue;
      days.push(idx);
      if (match[1]) {
        form.monthlyMode = "nthWeekday";
        form.monthlyOrdinal = parseInt(match[1], 10);
        form.monthlyWeekday = idx;
      }
    }
    if (days.length > 0) form.weekdays = days;
  }

  if (map.BYMONTHDAY) {
    const day = parseInt(map.BYMONTHDAY.split(",")[0], 10);
    if (day > 0) {
      form.monthlyDay = day;
      form.yearlyDay = day;
    }
  }
  if (map.BYMONTH) {
    const month = parseInt(map.BYMONTH.split(",")[0], 10);
    if (month >= 1 && month <= 12) form.yearlyMonth = month;
  }

  if (map.COUNT) {
    form.endMode = "count";
    form.count = Math.max(1, parseInt(map.COUNT, 10) || 1);
  } else if (map.UNTIL) {
    const match = /^(\d{4})(\d{2})(\d{2})/.exec(map.UNTIL);
    if (match) {
      form.endMode = "until";
      form.untilDate = `${match[1]}-${match[2]}-${match[3]}`;
    }
  }

  return form;
}

export function describeRRule(rrule: string, start: Date): string {
  if (!rrule.trim()) return "";
  const upper = rrule.toUpperCase();
  if (!/FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)/.test(upper)) return "Custom repeat";

  const form = parseRRule(rrule, start);
  const interval = form.interval;
  let base = "";

  switch (form.freq) {
    case "daily":
      base = interval === 1 ? "Daily" : `Every ${interval} days`;
      break;
    case "weekly": {
      const selected = new Set(form.weekdays);
      const ordered = [1, 2, 3, 4, 5, 6, 0].filter((d) => selected.has(d));
      const dayNames = ordered.map((d) => WEEKDAY_FULL[d]).join(", ");
      if (interval === 1) {
        base = ordered.length > 0 ? `Weekly on ${dayNames}` : "Weekly";
      } else {
        base =
          ordered.length > 0
            ? `Every ${interval} weeks on ${dayNames}`
            : `Every ${interval} weeks`;
      }
      break;
    }
    case "monthly": {
      const every = interval === 1 ? "Monthly" : `Every ${interval} months`;
      if (form.monthlyMode === "nthWeekday") {
        const ordinal =
          form.monthlyOrdinal < 0
            ? "last"
            : ORDINAL_WORDS[form.monthlyOrdinal] || `${form.monthlyOrdinal}th`;
        base = `${every} on the ${ordinal} ${WEEKDAY_FULL[form.monthlyWeekday]}`;
      } else {
        base = `${every} on day ${form.monthlyDay}`;
      }
      break;
    }
    case "yearly": {
      const every = interval === 1 ? "Annually" : `Every ${interval} years`;
      base = `${every} on ${MONTH_NAMES[form.yearlyMonth - 1]} ${form.yearlyDay}`;
      break;
    }
    default:
      return "";
  }

  if (form.endMode === "until" && form.untilDate) {
    const [y, m, d] = form.untilDate.split("-").map(Number);
    const until = new Date(y, (m || 1) - 1, d || 1);
    base += `, until ${until.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    })}`;
  } else if (form.endMode === "count") {
    base += `, ${form.count} time${form.count === 1 ? "" : "s"}`;
  }
  return base;
}
