import { useState } from "react";
import {
  Bell,
  CalendarDays,
  Clock,
  MapPin,
  Pencil,
  Repeat,
  Trash2,
  X,
} from "lucide-react";
import {
  addDays,
  describeReminder,
  formatDuration,
  formatTime,
  getEventColor,
  isSameDay,
  parseLocal,
  type Occurrence,
} from "@/lib/schedule";
import { describeRRule } from "@/lib/recurrence";

interface EventDetailPanelProps {
  occurrence: Occurrence | null;
  onClose: () => void;
  onEdit: (occ: Occurrence, scope: "occurrence" | "all") => void;
  onDelete: (occ: Occurrence, scope: "occurrence" | "all") => void;
}

function formatDetailDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function EventDetailPanel({
  occurrence,
  onClose,
  onEdit,
  onDelete,
}: EventDetailPanelProps) {
  const [menu, setMenu] = useState<"edit" | "delete" | null>(null);

  if (!occurrence) {
    return (
      <aside className="flex w-[272px] shrink-0 flex-col border-l border-border/60 bg-neutral-100/50 dark:bg-neutral-900/40">
        <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
          <span className="text-[11px] font-semibold text-muted-foreground">
            Event
          </span>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center text-muted-foreground">
          <CalendarDays className="size-7 opacity-40" />
          <p className="text-[11px] leading-snug">
            Select an event to see its details, or click an empty slot to create
            one.
          </p>
        </div>
      </aside>
    );
  }

  const occ = occurrence;
  const start = parseLocal(occ.start);
  const end = parseLocal(occ.end);
  const color = getEventColor(occ);
  const isAllDay = occ.allDay;
  const lastDay =
    isAllDay &&
    end.getHours() === 0 &&
    end.getMinutes() === 0 &&
    end.getSeconds() === 0
      ? addDays(end, -1)
      : end;
  const sameDayRange = isSameDay(start, lastDay);
  const repeatLabel = occ.recurring
    ? describeRRule(occ.rrule, parseLocal(occ.masterStart))
    : "";

  return (
    <aside className="relative flex w-[272px] shrink-0 flex-col border-l border-border/60 bg-neutral-100/50 dark:bg-neutral-900/40">
      <div className="flex shrink-0 items-center justify-between border-b border-border/60 px-3 py-2">
        <span className="text-[11px] font-semibold text-muted-foreground">
          Event
        </span>
        <button
          type="button"
          onClick={onClose}
          title="Close details"
          className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <div className="calendar-scroll min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <div className="mb-3 flex items-start gap-2">
          <span
            className="mt-1 size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: color }}
          />
          <h2 className="break-words text-base font-semibold leading-snug">
            {occ.name}
          </h2>
        </div>

        <div className="flex flex-col gap-2.5 text-[11px]">
          <div className="flex items-start gap-2">
            <Clock className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 font-medium tabular-nums">
                {isAllDay ? (
                  <span>All day</span>
                ) : (
                  <>
                    <span>{formatTime(start)}</span>
                    <span className="text-muted-foreground">→</span>
                    <span>{formatTime(end)}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[9px] text-muted-foreground">
                      {formatDuration(occ.duration)}
                    </span>
                  </>
                )}
              </div>
              <div className="mt-1 text-[10px] text-muted-foreground">
                {sameDayRange
                  ? formatDetailDate(start)
                  : `${formatDetailDate(start)} – ${formatDetailDate(lastDay)}`}
              </div>
            </div>
          </div>

          {occ.recurring && repeatLabel && (
            <div className="flex items-start gap-2">
              <Repeat className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <div className="text-[10.5px]">{repeatLabel}</div>
                <div className="text-[9px] text-muted-foreground">
                  {occ.originalStart
                    ? "This occurrence can be edited separately"
                    : "Repeating event"}
                </div>
              </div>
            </div>
          )}

          <div className="flex items-start gap-2">
            <Bell className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            <span className="text-[10.5px]">
              {describeReminder(occ.reminderMinutes)}
            </span>
          </div>

          {occ.location && (
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <span className="break-words text-[10.5px]">{occ.location}</span>
            </div>
          )}

          {occ.description && (
            <div className="rounded-lg border border-border/60 bg-background/40 p-2 text-[10.5px] leading-relaxed whitespace-pre-wrap dark:bg-input/20">
              {occ.description}
            </div>
          )}

          <div className="flex items-center gap-2 border-t border-border/60 pt-2.5">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: color }}
            />
            <div className="min-w-0">
              <div className="text-[10.5px] font-medium">Kairos</div>
              <div className="text-[9px] text-muted-foreground">
                Local calendar · Offline
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="relative flex shrink-0 items-center gap-1.5 border-t border-border/60 px-3 py-2">
        <button
          type="button"
          onClick={() => {
            if (occ.recurring) {
              setMenu((prev) => (prev === "edit" ? null : "edit"));
            } else {
              onEdit(occ, "all");
            }
          }}
          className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-medium transition-colors hover:bg-muted dark:bg-input/30"
        >
          <Pencil className="size-3" />
          Edit
        </button>
        <button
          type="button"
          onClick={() => {
            if (occ.recurring) {
              setMenu((prev) => (prev === "delete" ? null : "delete"));
            } else {
              onDelete(occ, "all");
            }
          }}
          className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-destructive/40 bg-destructive/10 px-2 text-[11px] font-medium text-destructive transition-colors hover:bg-destructive/20"
        >
          <Trash2 className="size-3" />
          Delete
        </button>

        {menu === "edit" && (
          <div className="absolute bottom-full left-2 right-2 z-30 mb-1 overflow-hidden rounded-lg border border-border bg-popover p-1 shadow-xl">
            <button
              type="button"
              onClick={() => {
                setMenu(null);
                onEdit(occ, "occurrence");
              }}
              className="block w-full rounded-md px-2 py-1.5 text-left text-[11px] hover:bg-muted"
            >
              This event only
            </button>
            <button
              type="button"
              onClick={() => {
                setMenu(null);
                onEdit(occ, "all");
              }}
              className="block w-full rounded-md px-2 py-1.5 text-left text-[11px] hover:bg-muted"
            >
              All events in series
            </button>
          </div>
        )}
        {menu === "delete" && (
          <div className="absolute bottom-full left-2 right-2 z-30 mb-1 overflow-hidden rounded-lg border border-border bg-popover p-1 shadow-xl">
            <button
              type="button"
              onClick={() => {
                setMenu(null);
                onDelete(occ, "occurrence");
              }}
              className="block w-full rounded-md px-2 py-1.5 text-left text-[11px] text-destructive hover:bg-destructive/10"
            >
              This event only
            </button>
            <button
              type="button"
              onClick={() => {
                setMenu(null);
                onDelete(occ, "all");
              }}
              className="block w-full rounded-md px-2 py-1.5 text-left text-[11px] text-destructive hover:bg-destructive/10"
            >
              All events in series
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
