import { CalendarDays, MapPin, Repeat } from "lucide-react";
import {
  addDays,
  dateKey,
  formatDuration,
  formatLongWeekday,
  formatMonthShort,
  formatTime,
  formatTimeRange,
  getEventColor,
  isSameDay,
  parseLocal,
  startOfDay,
  type Occurrence,
} from "@/lib/schedule";

interface ScheduleViewProps {
  occurrences: Occurrence[];
  today: Date;
  selectedKey: string | null;
  onSelectOccurrence: (occ: Occurrence) => void;
}

export function ScheduleView({
  occurrences,
  today,
  selectedKey,
  onSelectOccurrence,
}: ScheduleViewProps) {
  const groups = new Map<
    string,
    { date: Date; items: Occurrence[] }
  >();

  for (const occ of occurrences) {
    const start = parseLocal(occ.start);
    const key = dateKey(start);
    const day = startOfDay(start);
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(occ);
    } else {
      groups.set(key, { date: day, items: [occ] });
    }
  }

  const sortedGroups = [...groups.values()].sort(
    (a, b) => a.date.getTime() - b.date.getTime(),
  );
  for (const group of sortedGroups) {
    group.items.sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return parseLocal(a.start).getTime() - parseLocal(b.start).getTime();
    });
  }

  if (sortedGroups.length === 0) {
    return (
      <div className="flex h-full flex-1 flex-col items-center justify-center gap-2 text-muted-foreground">
        <CalendarDays className="size-8 opacity-50" />
        <p className="text-xs">No upcoming events</p>
      </div>
    );
  }

  return (
    <div className="calendar-scroll h-full min-h-0 flex-1 overflow-y-auto px-4 py-3">
      <div className="mx-auto flex max-w-3xl flex-col gap-3">
        {sortedGroups.map((group) => {
          const isToday = isSameDay(group.date, today);
          const isTomorrow = isSameDay(group.date, addDays(today, 1));
          const relative = isToday ? "Today" : isTomorrow ? "Tomorrow" : null;
          return (
            <section key={group.date.getTime()}>
              <div className="mb-1.5 flex items-baseline gap-2 border-b border-border/60 pb-1">
                <span className="text-[11px] font-semibold">
                  {formatLongWeekday(group.date)}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {formatMonthShort(group.date)} {group.date.getDate()},{" "}
                  {group.date.getFullYear()}
                </span>
                {relative && (
                  <span className="ml-auto rounded-full bg-blue-500/15 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-blue-400">
                    {relative}
                  </span>
                )}
              </div>
              <div className="flex flex-col gap-1">
                {group.items.map((occ) => {
                  const start = parseLocal(occ.start);
                  const end = parseLocal(occ.end);
                  const color = getEventColor(occ);
                  const selected = selectedKey === occ.occurrenceKey;
                  return (
                    <button
                      key={occ.occurrenceKey}
                      type="button"
                      onClick={() => onSelectOccurrence(occ)}
                      className={`flex w-full items-center gap-3 rounded-lg border border-transparent px-2 py-1.5 text-left transition-colors hover:border-border/60 hover:bg-muted/40 ${
                        selected
                          ? "border-border/70 bg-muted/50"
                          : ""
                      }`}
                    >
                      <div className="w-28 shrink-0 text-right">
                        <div className="text-[10.5px] font-medium tabular-nums">
                          {occ.allDay ? "All day" : formatTime(start)}
                        </div>
                        {!occ.allDay && (
                          <div className="text-[9px] text-muted-foreground tabular-nums">
                            {formatDuration(occ.duration)}
                          </div>
                        )}
                      </div>
                      <span
                        className="h-8 w-1 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold">
                            {occ.name}
                          </span>
                          {occ.recurring && (
                            <Repeat className="size-3 shrink-0 text-muted-foreground" />
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 text-[10px] text-muted-foreground">
                          {!occ.allDay && (
                            <span className="tabular-nums">
                              {formatTimeRange(start, end)}
                            </span>
                          )}
                          {occ.location && (
                            <span className="flex items-center gap-0.5 truncate">
                              <MapPin className="size-2.5 shrink-0" />
                              {occ.location}
                            </span>
                          )}
                          {occ.description && (
                            <span className="truncate">{occ.description}</span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
