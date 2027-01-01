import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, Clock, MapPin, Repeat, Trash2 } from "lucide-react";
import { DatePicker } from "@/components/ui/date-picker";
import { TimePicker } from "@/components/ui/time-picker";
import {
  addDays,
  COLORS,
  DEFAULT_COLOR,
  formatFullDate,
  parseLocal,
  startOfDay,
  toLocalIso,
  pad2,
  type EventInput,
  type EventRecord,
  type Occurrence,
} from "@/lib/schedule";
import {
  buildRRule,
  defaultRepeatForm,
  describeRRule,
  MONTH_NAMES,
  parseRRule,
  WEEKDAY_FULL,
  WEEKDAY_SHORT,
  type RepeatForm,
} from "@/lib/recurrence";

export type EventModalState =
  | {
      mode: "create";
      date: Date;
      startMinutes?: number;
      durationMinutes?: number;
      allDay?: boolean;
    }
  | { mode: "edit-all"; master: EventRecord }
  | { mode: "edit-occurrence"; occurrence: Occurrence };

interface EventModalProps {
  state: EventModalState;
  onClose: () => void;
  onCreate: (input: EventInput) => Promise<void>;
  onUpdateAll: (id: number, input: EventInput) => Promise<void>;
  onUpdateOccurrence: (
    eventId: number,
    occurrenceStart: string,
    input: EventInput,
  ) => Promise<void>;
  onDeleteAll: (id: number) => Promise<void>;
  onDeleteOccurrence: (eventId: number, occurrenceStart: string) => Promise<void>;
}

const REMINDER_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: "No reminder" },
  { value: 0, label: "At start time" },
  { value: 5, label: "5 minutes before" },
  { value: 10, label: "10 minutes before" },
  { value: 15, label: "15 minutes before" },
  { value: 30, label: "30 minutes before" },
  { value: 60, label: "1 hour before" },
  { value: 120, label: "2 hours before" },
  { value: 1440, label: "1 day before" },
];

function dateInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function timeInputValue(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function parseDateInput(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function parseTimeInput(value: string): { h: number; m: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return { h, m };
}

function combineDateTime(dateStr: string, timeStr: string): Date | null {
  const date = parseDateInput(dateStr);
  const time = parseTimeInput(timeStr);
  if (!date || !time) return null;
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    time.h,
    time.m,
    0,
    0,
  );
}

function minutesToTime(minutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(minutes)));
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

function daysBetweenInclusive(start: Date, end: Date): number {
  const a = startOfDay(start).getTime();
  const b = startOfDay(end).getTime();
  return Math.round((b - a) / 86_400_000) + 1;
}

interface InitialForm {
  name: string;
  description: string;
  location: string;
  color: string;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  reminderMinutes: number | null;
  repeat: RepeatForm;
  initialRrule: string;
  repeatEditable: boolean;
}

function computeInitial(state: EventModalState): InitialForm {
  if (state.mode === "create") {
    const allDay = state.allDay ?? false;
    const start = allDay
      ? startOfDay(state.date)
      : new Date(
          state.date.getFullYear(),
          state.date.getMonth(),
          state.date.getDate(),
          0,
          state.startMinutes ?? 9 * 60,
          0,
          0,
        );
    const durationMinutes = state.durationMinutes ?? 60;
    const end = allDay
      ? start
      : new Date(start.getTime() + durationMinutes * 60_000);
    return {
      name: "",
      description: "",
      location: "",
      color: DEFAULT_COLOR,
      allDay,
      startDate: dateInputValue(start),
      startTime: timeInputValue(start),
      endDate: dateInputValue(end),
      endTime: timeInputValue(end),
      reminderMinutes: 0,
      repeat: defaultRepeatForm(start),
      initialRrule: "",
      repeatEditable: true,
    };
  }

  if (state.mode === "edit-all") {
    const master = state.master;
    const start = parseLocal(master.start);
    const durationDays = Math.max(1, Math.round(master.duration / 86_400));
    const end = master.allDay
      ? addDays(startOfDay(start), durationDays - 1)
      : new Date(start.getTime() + master.duration * 1000);
    return {
      name: master.name,
      description: master.description,
      location: master.location,
      color: master.color || DEFAULT_COLOR,
      allDay: master.allDay,
      startDate: dateInputValue(start),
      startTime: timeInputValue(start),
      endDate: dateInputValue(end),
      endTime: timeInputValue(end),
      reminderMinutes: master.reminderMinutes,
      repeat: parseRRule(master.rrule, start),
      initialRrule: master.rrule,
      repeatEditable: true,
    };
  }

  const occ = state.occurrence;
  const start = parseLocal(occ.start);
  const end = occ.allDay
    ? addDays(startOfDay(start), Math.max(1, Math.round(occ.duration / 86_400)) - 1)
    : new Date(start.getTime() + occ.duration * 1000);
  const masterStart = parseLocal(occ.masterStart);
  return {
    name: occ.name,
    description: occ.description,
    location: occ.location,
    color: occ.color || DEFAULT_COLOR,
    allDay: occ.allDay,
    startDate: dateInputValue(start),
    startTime: timeInputValue(start),
    endDate: dateInputValue(end),
    endTime: timeInputValue(end),
    reminderMinutes: occ.reminderMinutes,
    repeat: parseRRule(occ.rrule, masterStart),
    initialRrule: occ.rrule,
    repeatEditable: false,
  };
}

export function EventModal({
  state,
  onClose,
  onCreate,
  onUpdateAll,
  onUpdateOccurrence,
  onDeleteAll,
  onDeleteOccurrence,
}: EventModalProps) {
  const initial = useMemo(() => computeInitial(state), [state]);
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [location, setLocation] = useState(initial.location);
  const [color, setColor] = useState(initial.color);
  const [allDay, setAllDay] = useState(initial.allDay);
  const [startDate, setStartDate] = useState(initial.startDate);
  const [startTime, setStartTime] = useState(initial.startTime);
  const [endDate, setEndDate] = useState(initial.endDate);
  const [endTime, setEndTime] = useState(initial.endTime);
  const [reminderMinutes, setReminderMinutes] = useState<number | null>(
    initial.reminderMinutes,
  );
  const [repeat, setRepeat] = useState<RepeatForm>(initial.repeat);
  const [repeatTouched, setRepeatTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const repeatSummary = useMemo(() => {
    if (!initial.repeatEditable) {
      return describeRRule(initial.initialRrule, parseLocal(
        state.mode === "edit-occurrence" ? state.occurrence.masterStart : initial.startDate,
      ));
    }
    const rrule =
      state.mode === "edit-all" && !repeatTouched
        ? initial.initialRrule
        : buildRRule(repeat);
    const baseDate = parseDateInput(startDate) ?? new Date();
    return describeRRule(rrule, baseDate);
  }, [initial, repeat, repeatTouched, startDate, state]);

  function updateRepeat(patch: Partial<RepeatForm>) {
    setRepeat((prev) => ({ ...prev, ...patch }));
    setRepeatTouched(true);
  }

  function updateRepeatWeekday(day: number) {
    setRepeat((prev) => {
      const has = prev.weekdays.includes(day);
      const next = has
        ? prev.weekdays.filter((d) => d !== day)
        : [...prev.weekdays, day];
      return { ...prev, weekdays: next.length > 0 ? next : [day] };
    });
    setRepeatTouched(true);
  }

  function handleToggleAllDay(next: boolean) {
    setAllDay(next);
    if (next) {
      if (endDate < startDate) setEndDate(startDate);
    } else {
      const baseDate = parseDateInput(startDate) ?? new Date();
      setEndDate(startDate);
      const time = parseTimeInput(startTime);
      if (time) {
        const total = time.h * 60 + time.m + 60;
        const nextDay = total >= 1440;
        const mins = ((total % 1440) + 1440) % 1440;
        setEndTime(minutesToTime(mins));
        setEndDate(
          dateInputValue(nextDay ? addDays(baseDate, 1) : baseDate),
        );
      }
    }
  }

  function handleStartDateChange(value: string) {
    setStartDate(value);
    if (allDay && endDate < value) {
      setEndDate(value);
    }
  }

  function validateAndBuild(): { input: EventInput; startDateObj: Date } | string {
    const trimmedName = name.trim();
    if (!trimmedName) return "Please enter an event name.";

    let start: Date;
    let duration: number;
    if (allDay) {
      const startD = parseDateInput(startDate);
      const endD = parseDateInput(endDate);
      if (!startD || !endD) return "Please choose valid dates.";
      if (endD < startD) return "End date must be on or after the start date.";
      start = startOfDay(startD);
      const days = daysBetweenInclusive(startD, endD);
      duration = days * 86_400;
    } else {
      const startDt = combineDateTime(startDate, startTime);
      const endDt = combineDateTime(endDate, endTime);
      if (!startDt || !endDt) return "Please choose a valid start and end.";
      if (endDt <= startDt) return "End must be after start.";
      start = startDt;
      duration = Math.max(60, Math.round((endDt.getTime() - startDt.getTime()) / 1000));
    }

    let rrule: string;
    if (state.mode === "edit-occurrence") {
      rrule = state.occurrence.rrule;
    } else if (state.mode === "edit-all" && !repeatTouched) {
      rrule = state.master.rrule;
    } else {
      if (
        repeat.freq !== "none" &&
        repeat.endMode === "until" &&
        repeat.untilDate &&
        repeat.untilDate < startDate
      ) {
        return "Repeat end date must be on or after the start date.";
      }
      rrule = buildRRule(repeat);
    }

    return {
      startDateObj: start,
      input: {
        name: trimmedName,
        description: description.trim(),
        location: location.trim(),
        color,
        start: toLocalIso(start),
        duration,
        allDay,
        rrule,
        reminderMinutes,
      },
    };
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    const built = validateAndBuild();
    if (typeof built === "string") {
      setError(built);
      return;
    }
    setSubmitting(true);
    try {
      if (state.mode === "create") {
        await onCreate(built.input);
      } else if (state.mode === "edit-all") {
        await onUpdateAll(state.master.id, built.input);
      } else {
        await onUpdateOccurrence(
          state.occurrence.eventId,
          state.occurrence.originalStart ?? state.occurrence.start,
          built.input,
        );
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      if (state.mode === "edit-all") {
        await onDeleteAll(state.master.id);
      } else if (state.mode === "edit-occurrence") {
        await onDeleteOccurrence(
          state.occurrence.eventId,
          state.occurrence.originalStart ?? state.occurrence.start,
        );
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  }

  const startDateObj = parseDateInput(startDate) ?? new Date();
  const isEditing = state.mode !== "create";

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      data-tauri-drag-region="false"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        data-tauri-drag-region="false"
        className="max-h-[92vh] w-full max-w-[420px] space-y-3 overflow-y-auto rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-2xl"
      >
        <h2 className="text-sm font-semibold">
          {state.mode === "create"
            ? "New event"
            : state.mode === "edit-all"
              ? "Edit event"
              : "Edit this occurrence"}
        </h2>

        <input
          ref={nameRef}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Add title"
          maxLength={200}
          className="h-9 w-full rounded-lg border border-input bg-background/60 px-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30"
        />

        <label className="flex items-center gap-2 text-xs text-foreground/90">
          <input
            type="checkbox"
            checked={allDay}
            onChange={(event) => handleToggleAllDay(event.target.checked)}
            className="size-3.5 accent-blue-500"
          />
          All day
        </label>

        <div className="space-y-2 rounded-lg border border-border/70 bg-background/40 p-2 dark:bg-input/20">
          <span className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            <Clock className="size-3" />
            {allDay ? "Dates" : "Start & end"}
          </span>
          <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5">
            <span className="w-7 text-[10px] text-muted-foreground">Start</span>
            <DatePicker
              value={parseDateInput(startDate) ?? undefined}
              onChange={(date) => handleStartDateChange(dateInputValue(date))}
              className="w-full"
            />
            {!allDay && <TimePicker value={startTime} onChange={setStartTime} />}
          </div>
          <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5">
            <span className="w-7 text-[10px] text-muted-foreground">End</span>
            <DatePicker
              value={parseDateInput(endDate) ?? undefined}
              onChange={(date) => setEndDate(dateInputValue(date))}
              minDate={parseDateInput(startDate) ?? undefined}
              className="w-full"
            />
            {!allDay && <TimePicker value={endTime} onChange={setEndTime} />}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1 text-[9px] font-medium text-muted-foreground">
              <Repeat className="size-3" /> Repeat
            </span>
            {initial.repeatEditable ? (
              <select
                value={repeat.freq}
                onChange={(event) => {
                  const freq = event.target.value as RepeatForm["freq"];
                  updateRepeat({ freq });
                }}
                className="h-7 w-full rounded-md border border-input bg-background/60 px-1.5 text-[11px] outline-none focus-visible:border-ring dark:bg-input/30"
              >
                <option value="none">Does not repeat</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            ) : (
              <span className="flex h-7 items-center rounded-md border border-border/60 bg-muted/40 px-1.5 text-[10px] text-muted-foreground">
                Repeating series
              </span>
            )}
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1 text-[9px] font-medium text-muted-foreground">
              <Bell className="size-3" /> Reminder
            </span>
            <select
              value={reminderMinutes === null ? "none" : String(reminderMinutes)}
              onChange={(event) => {
                const value = event.target.value;
                setReminderMinutes(value === "none" ? null : Number(value));
              }}
              className="h-7 w-full rounded-md border border-input bg-background/60 px-1.5 text-[11px] outline-none focus-visible:border-ring dark:bg-input/30"
            >
              {REMINDER_OPTIONS.map((opt) => (
                <option
                  key={opt.label}
                  value={opt.value === null ? "none" : String(opt.value)}
                >
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {state.mode === "edit-occurrence" && (
          <p className="rounded-md bg-muted/50 px-2 py-1.5 text-[10px] leading-snug text-muted-foreground">
            {initial.initialRrule
              ? `This event repeats${repeatSummary ? ` (${repeatSummary})` : ""}. Changes here only affect this occurrence.`
              : "Changes here only affect this occurrence."}
          </p>
        )}

        {initial.repeatEditable && repeat.freq !== "none" && (
          <div className="space-y-2 rounded-lg border border-border/70 bg-background/40 p-2 dark:bg-input/20">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-muted-foreground">Every</span>
              <input
                type="number"
                min={1}
                max={999}
                value={repeat.interval}
                onChange={(event) =>
                  updateRepeat({
                    interval: Math.max(1, Number(event.target.value) || 1),
                  })
                }
                className="h-6 w-14 rounded border border-input bg-background/60 px-1.5 text-[11px] outline-none dark:bg-input/30"
              />
              <span className="text-muted-foreground">
                {repeat.freq === "daily"
                  ? repeat.interval === 1
                    ? "day"
                    : "days"
                  : repeat.freq === "weekly"
                    ? repeat.interval === 1
                      ? "week"
                      : "weeks"
                    : repeat.freq === "monthly"
                      ? repeat.interval === 1
                        ? "month"
                        : "months"
                      : repeat.interval === 1
                        ? "year"
                        : "years"}
              </span>
            </div>

            {repeat.freq === "weekly" && (
              <div className="flex flex-wrap gap-1">
                {WEEKDAY_SHORT.map((label, day) => {
                  const active = repeat.weekdays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => updateRepeatWeekday(day)}
                      className={`size-7 rounded-full text-[10px] font-medium transition-colors ${
                        active
                          ? "bg-blue-500 text-white"
                          : "bg-muted text-muted-foreground hover:bg-muted/70"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}

            {repeat.freq === "monthly" && (
              <div className="space-y-1.5 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    checked={repeat.monthlyMode === "dayOfMonth"}
                    onChange={() =>
                      updateRepeat({ monthlyMode: "dayOfMonth" })
                    }
                    className="accent-blue-500"
                  />
                  <span>On day</span>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={repeat.monthlyDay}
                    disabled={repeat.monthlyMode !== "dayOfMonth"}
                    onChange={(event) =>
                      updateRepeat({
                        monthlyDay: Math.min(
                          31,
                          Math.max(1, Number(event.target.value) || 1),
                        ),
                      })
                    }
                    className="h-6 w-14 rounded border border-input bg-background/60 px-1.5 text-[11px] disabled:opacity-40 dark:bg-input/30"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="radio"
                    checked={repeat.monthlyMode === "nthWeekday"}
                    onChange={() =>
                      updateRepeat({ monthlyMode: "nthWeekday" })
                    }
                    className="accent-blue-500"
                  />
                  <span>On the</span>
                  <select
                    value={String(repeat.monthlyOrdinal)}
                    disabled={repeat.monthlyMode !== "nthWeekday"}
                    onChange={(event) =>
                      updateRepeat({
                        monthlyOrdinal: Number(event.target.value),
                      })
                    }
                    className="h-6 rounded border border-input bg-background/60 px-1 text-[11px] disabled:opacity-40 dark:bg-input/30"
                  >
                    <option value="1">first</option>
                    <option value="2">second</option>
                    <option value="3">third</option>
                    <option value="4">fourth</option>
                    <option value="-1">last</option>
                  </select>
                  <select
                    value={String(repeat.monthlyWeekday)}
                    disabled={repeat.monthlyMode !== "nthWeekday"}
                    onChange={(event) =>
                      updateRepeat({
                        monthlyWeekday: Number(event.target.value),
                      })
                    }
                    className="h-6 rounded border border-input bg-background/60 px-1 text-[11px] disabled:opacity-40 dark:bg-input/30"
                  >
                    {WEEKDAY_FULL.map((label, day) => (
                      <option key={day} value={String(day)}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {repeat.freq === "yearly" && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-muted-foreground">On</span>
                <select
                  value={String(repeat.yearlyMonth)}
                  onChange={(event) =>
                    updateRepeat({ yearlyMonth: Number(event.target.value) })
                  }
                  className="h-6 rounded border border-input bg-background/60 px-1 text-[11px] dark:bg-input/30"
                >
                  {MONTH_NAMES.map((month, index) => (
                    <option key={month} value={String(index + 1)}>
                      {month}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={repeat.yearlyDay}
                  onChange={(event) =>
                    updateRepeat({
                      yearlyDay: Math.min(
                        31,
                        Math.max(1, Number(event.target.value) || 1),
                      ),
                    })
                  }
                  className="h-6 w-14 rounded border border-input bg-background/60 px-1.5 text-[11px] dark:bg-input/30"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-muted-foreground">Ends</span>
              <select
                value={repeat.endMode}
                onChange={(event) =>
                  updateRepeat({
                    endMode: event.target.value as RepeatForm["endMode"],
                  })
                }
                className="h-6 rounded border border-input bg-background/60 px-1 text-[11px] dark:bg-input/30"
              >
                <option value="never">Never</option>
                <option value="until">On date</option>
                <option value="count">After</option>
              </select>
              {repeat.endMode === "until" && (
                <DatePicker
                  value={
                    parseDateInput(repeat.untilDate || startDate) ?? undefined
                  }
                  onChange={(date) =>
                    updateRepeat({ untilDate: dateInputValue(date) })
                  }
                  minDate={parseDateInput(startDate) ?? undefined}
                  displayFormat="MMM d, yyyy"
                  className="h-6 px-1.5 text-[11px]"
                />
              )}
              {repeat.endMode === "count" && (
                <>
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    value={repeat.count}
                    onChange={(event) =>
                      updateRepeat({
                        count: Math.max(1, Number(event.target.value) || 1),
                      })
                    }
                    className="h-6 w-16 rounded border border-input bg-background/60 px-1 text-[11px] dark:bg-input/30"
                  />
                  <span className="text-muted-foreground">occurrences</span>
                </>
              )}
            </div>
            {repeatSummary && (
              <p className="text-[10px] leading-snug text-muted-foreground">
                {repeatSummary}
              </p>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <label className="flex items-center gap-1.5 rounded-md border border-input bg-background/60 px-2 dark:bg-input/30">
            <MapPin className="size-3.5 shrink-0 text-muted-foreground" />
            <input
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              placeholder="Add location"
              maxLength={200}
              className="h-8 w-full bg-transparent text-[11px] outline-none placeholder:text-muted-foreground"
            />
          </label>
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Add description"
            maxLength={2000}
            rows={2}
            className="w-full resize-none rounded-md border border-input bg-background/60 px-2 py-1.5 text-[11px] leading-snug outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
            Color
          </span>
          {COLORS.map((swatch) => (
            <button
              key={swatch}
              type="button"
              onClick={() => setColor(swatch)}
              title={swatch}
              className={`size-4 rounded-full border transition-transform ${
                color.toLowerCase() === swatch.toLowerCase()
                  ? "scale-110 border-foreground ring-2 ring-ring/60"
                  : "border-black/15 dark:border-white/15"
              }`}
              style={{ backgroundColor: swatch }}
            />
          ))}
        </div>

        {error && (
          <p className="text-[10px] leading-snug text-destructive">{error}</p>
        )}
        <p className="text-[9px] leading-snug text-muted-foreground">
          {formatFullDate(startDateObj)} ·{" "}
          {allDay
            ? `${daysBetweenInclusive(
                parseDateInput(startDate) ?? startDateObj,
                parseDateInput(endDate) ?? startDateObj,
              )} day(s)`
            : "Times are in your local timezone"}
        </p>

        <div className="flex items-center gap-1.5 pt-1">
          {isEditing && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={submitting}
              className="flex h-8 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-50"
            >
              <Trash2 className="size-3.5" />
              Delete
            </button>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="h-8 rounded-md border border-border bg-background px-3 text-[11px] font-medium transition-colors hover:bg-muted disabled:opacity-50 dark:bg-input/30"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-8 rounded-md bg-primary px-4 text-[11px] font-semibold text-primary-foreground transition-colors hover:bg-primary/80 disabled:opacity-50"
            >
              {state.mode === "create" ? "Add" : "Save"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
