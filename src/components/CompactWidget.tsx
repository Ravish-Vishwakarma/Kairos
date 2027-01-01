import { PinOff } from "lucide-react";
import {
  formatClock,
  formatRemaining,
  formatTime,
  getEventColor,
  parseLocal,
  type Occurrence,
} from "@/lib/schedule";

interface CompactWidgetProps {
  occurrences: Occurrence[];
  now: Date;
  onUnpin: () => void;
}

export function CompactWidget({
  occurrences,
  now,
  onUnpin,
}: CompactWidgetProps) {
  const nowMs = now.getTime();

  const activeList = occurrences
    .filter((occ) => {
      const start = parseLocal(occ.start).getTime();
      const end = parseLocal(occ.end).getTime();
      return start <= nowMs && end > nowMs;
    })
    .sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? 1 : -1;
      const diff = parseLocal(a.start).getTime() - parseLocal(b.start).getTime();
      return diff !== 0 ? diff : a.eventId - b.eventId;
    });
  const active = activeList.length > 0 ? activeList[activeList.length - 1] : null;

  const next =
    active === null
      ? (occurrences
          .filter((occ) => parseLocal(occ.start).getTime() > nowMs)
          .sort(
            (a, b) =>
              parseLocal(a.start).getTime() - parseLocal(b.start).getTime(),
          )[0] ?? null)
      : null;

  const shown = active ?? next;
  let remainingSeconds = 0;
  let progress = 0;
  if (shown) {
    const startMs = parseLocal(shown.start).getTime();
    const endMs = parseLocal(shown.end).getTime();
    const target = active ? endMs : startMs;
    remainingSeconds = Math.max(0, (target - nowMs) / 1000);
    const span = Math.max(1, endMs - startMs);
    progress = Math.min(1, Math.max(0, (nowMs - startMs) / span));
  }
  const color = shown ? getEventColor(shown) : "#9ca3af";

  return (
    <div
      data-tauri-drag-region="deep"
      className="flex h-dvh w-full select-none items-center gap-2 overflow-hidden rounded-xl border border-border/70 bg-background px-2.5 py-1.5 text-foreground"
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
            {shown ? shown.name : "No upcoming events"}
          </span>
          <span
            data-tauri-drag-region
            className="shrink-0 text-[11px] font-semibold leading-none tabular-nums text-foreground/85"
          >
            {active
              ? formatRemaining(remainingSeconds)
              : next
                ? formatTime(parseLocal(next.start))
                : formatClock(now)}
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
        {shown && (
          <div
            data-tauri-drag-region
            className="flex items-center justify-between gap-2 text-[8px] leading-none tabular-nums text-muted-foreground"
          >
            {shown.allDay ? (
              <span>All day</span>
            ) : (
              <span>{formatTime(parseLocal(shown.start))}</span>
            )}
            <span className="truncate">
              {active ? "In progress" : "Up next"}
            </span>
            <span>
              {shown.allDay
                ? formatClock(now)
                : formatTime(parseLocal(shown.end))}
            </span>
          </div>
        )}
      </div>

      <button
        data-tauri-drag-region="false"
        onClick={onUnpin}
        title="Hide pinned widget"
        className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-black/10 hover:text-foreground dark:hover:bg-white/10"
      >
        <PinOff className="size-3.5" />
      </button>
    </div>
  );
}
