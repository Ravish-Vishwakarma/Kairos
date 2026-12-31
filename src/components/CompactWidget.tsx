import { PinOff } from "lucide-react";
import {
  DAY_SECONDS,
  formatClock,
  formatRemaining,
  formatTime,
  getColor,
  type ScheduleEvent,
} from "@/lib/schedule";

interface CompactWidgetProps {
  events: ScheduleEvent[];
  now: number;
  onUnpin: () => void;
}

export function CompactWidget({ events, now, onUnpin }: CompactWidgetProps) {
  const currentSeconds = ((now % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS;

  const active =
    [...events]
      .filter(
        (event) =>
          currentSeconds >= event.start &&
          currentSeconds < event.start + event.duration,
      )
      .sort((a, b) => b.start - a.start)[0] ?? null;

  const remaining = active
    ? Math.max(0, active.start + active.duration - currentSeconds)
    : 0;
  const progress = active
    ? Math.min(
        1,
        Math.max(0, (currentSeconds - active.start) / active.duration),
      )
    : 0;
  const color = active ? getColor(active.id) : "#9ca3af";

  return (
    <div
      data-tauri-drag-region
      className="flex h-dvh w-full select-none items-center gap-2 overflow-hidden rounded-lg border border-border/70 bg-neutral-100/95 px-2.5 py-1.5 text-foreground dark:bg-neutral-950/95"
    >
      <span
        data-tauri-drag-region
        className="size-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
      />

      <div
        data-tauri-drag-region
        className="flex min-w-0 flex-1 flex-col justify-center gap-1"
      >
        <div
          data-tauri-drag-region
          className="flex min-w-0 items-baseline justify-between gap-2"
        >
          <span
            data-tauri-drag-region
            className="truncate text-[11px] font-semibold leading-none"
          >
            {active ? active.name : "No active task"}
          </span>
          <span
            data-tauri-drag-region
            className="shrink-0 text-[11px] font-semibold leading-none tabular-nums text-foreground/85"
          >
            {active ? formatRemaining(remaining) : formatClock(currentSeconds)}
          </span>
        </div>
        <div
          data-tauri-drag-region
          className="h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10"
        >
          <div
            className="h-full rounded-full transition-[width] duration-1000 ease-linear"
            style={{
              width: `${progress * 100}%`,
              backgroundColor: color,
            }}
          />
        </div>
        {active && (
          <div
            data-tauri-drag-region
            className="flex items-center justify-between gap-2 text-[8px] leading-none tabular-nums text-muted-foreground"
          >
            <span>{formatTime(active.start)}</span>
            <span>{formatTime(active.start + active.duration)}</span>
          </div>
        )}
      </div>

      <button
        data-tauri-drag-region="false"
        onClick={onUnpin}
        title="Back to day view"
        className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-black/10 hover:text-foreground dark:hover:bg-white/10"
      >
        <PinOff className="size-3.5" />
      </button>
    </div>
  );
}
