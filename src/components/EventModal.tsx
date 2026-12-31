import { useEffect, useRef, useState } from "react";
import { Clock, Trash2 } from "lucide-react";
import {
  DAY_SECONDS,
  formatDuration,
  formatTimeRange,
} from "@/lib/schedule";

export type ModalState =
  | { mode: "create"; start: number; duration: number }
  | {
      mode: "edit";
      id: number;
      name: string;
      description: string;
      start: number;
      duration: number;
    };

interface EventModalProps {
  modal: ModalState;
  onCancel: () => void;
  onCreate: (
    name: string,
    description: string,
    start: number,
    duration: number,
  ) => Promise<void>;
  onUpdate: (
    id: number,
    name: string,
    description: string,
    start: number,
    duration: number,
  ) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
}

/** seconds-from-midnight -> "HH:MM" for <input type="time"> */
function toTimeInputValue(seconds: number): string {
  if (seconds >= DAY_SECONDS) return "00:00";
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** "HH:MM" -> seconds from midnight, or null if empty/invalid. */
function parseTimeInputValue(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 3600 + minutes * 60;
}

/**
 * Resolves start/end inputs into a start + duration within the same day.
 * "00:00" as the end time means midnight (end of day) when it is not after
 * the start time, e.g. 23:30 -> 00:00 is a 30-minute task.
 */
function resolveRange(
  startValue: string,
  endValue: string,
): { start: number; duration: number } | null {
  const start = parseTimeInputValue(startValue);
  let end = parseTimeInputValue(endValue);
  if (start === null || end === null) return null;
  if (end <= start) {
    if (end === 0) {
      end = DAY_SECONDS;
    } else {
      return null;
    }
  }
  const duration = end - start;
  if (duration <= 0) return null;
  return { start, duration };
}

export function EventModal({
  modal,
  onCancel,
  onCreate,
  onUpdate,
  onDelete,
}: EventModalProps) {
  const [name, setName] = useState(modal.mode === "edit" ? modal.name : "");
  const [description, setDescription] = useState(
    modal.mode === "edit" ? modal.description : "",
  );
  const [startValue, setStartValue] = useState(() =>
    toTimeInputValue(modal.start),
  );
  const [endValue, setEndValue] = useState(() =>
    toTimeInputValue(modal.start + modal.duration),
  );
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const range = resolveRange(startValue, endValue);
  const canSubmit = name.trim().length > 0 && range !== null && !submitting;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit || !range) return;
    const trimmed = name.trim();
    const trimmedDescription = description.trim();
    setSubmitting(true);
    try {
      if (modal.mode === "create") {
        await onCreate(
          trimmed,
          trimmedDescription,
          range.start,
          range.duration,
        );
      } else {
        await onUpdate(
          modal.id,
          trimmed,
          trimmedDescription,
          range.start,
          range.duration,
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (modal.mode !== "edit" || submitting) return;
    setSubmitting(true);
    try {
      await onDelete(modal.id);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/45 p-3 backdrop-blur-[1px]"
      data-tauri-drag-region="false"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <form
        onSubmit={handleSubmit}
        data-tauri-drag-region="false"
        className="w-full max-w-[258px] space-y-2.5 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-2xl"
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold">
              {modal.mode === "create" ? "New task" : "Edit task"}
            </h2>
            <span className="text-[10px] text-muted-foreground">
              Repeats daily
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <Clock className="size-3 shrink-0" />
            <span className="truncate tabular-nums">
              {range
                ? formatTimeRange(range.start, range.duration)
                : "Set a valid time range"}
            </span>
            <span className="ml-auto shrink-0 rounded bg-muted px-1.5 py-0.5 text-[9px] tabular-nums">
              {range ? formatDuration(range.duration) : "--"}
            </span>
          </div>
        </div>

        <input
          ref={inputRef}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Task name"
          maxLength={80}
          className="h-8 w-full rounded-lg border border-input bg-background/60 px-2.5 text-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30"
        />

        <textarea
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Description (optional)"
          maxLength={500}
          rows={2}
          className="w-full resize-none rounded-lg border border-input bg-background/60 px-2.5 py-1.5 text-[11px] leading-snug outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30"
        />

        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[9px] font-medium text-muted-foreground">
              Start time
            </span>
            <input
              type="time"
              step={60}
              value={startValue}
              onChange={(event) => setStartValue(event.target.value)}
              className="h-7 w-full min-w-0 rounded-md border border-input bg-background/60 px-1.5 text-[11px] tabular-nums outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30"
            />
          </label>
          <label className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[9px] font-medium text-muted-foreground">
              End time
            </span>
            <input
              type="time"
              step={60}
              value={endValue}
              onChange={(event) => setEndValue(event.target.value)}
              className="h-7 w-full min-w-0 rounded-md border border-input bg-background/60 px-1.5 text-[11px] tabular-nums outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30"
            />
          </label>
        </div>

        {!range && (
          <p className="text-[9px] leading-snug text-destructive">
            End time must be after start time (use 00:00 to end at midnight).
          </p>
        )}
        {range && range.duration === DAY_SECONDS && (
          <p className="text-[9px] leading-snug text-muted-foreground">
            This task spans the entire day.
          </p>
        )}
        {modal.mode === "edit" && range && (
          <p className="text-[9px] leading-snug text-muted-foreground">
            Tip: you can also drag the block to move it, or drag its bottom
            edge to resize it.
          </p>
        )}

        <div className="flex items-center gap-1.5 pt-0.5">
          {modal.mode === "edit" && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={submitting}
              className="flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-50"
            >
              <Trash2 className="size-3" />
              Delete
            </button>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="h-7 rounded-md border border-border bg-background px-2.5 text-[11px] font-medium transition-colors hover:bg-muted disabled:opacity-50 dark:bg-input/30"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="h-7 rounded-md bg-primary px-3 text-[11px] font-semibold text-primary-foreground transition-colors hover:bg-primary/80 disabled:opacity-50"
            >
              {modal.mode === "create" ? "Add" : "Save"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
