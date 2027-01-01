import {
  formatTimeCompact,
  getEventColor,
  getTextColor,
  isSameDay,
  isSameMonth,
  occurrencesForDay,
  parseLocal,
  startOfMonth,
  startOfWeek,
  addDays,
  type Occurrence,
} from "@/lib/schedule";

const WEEKDAY_HEADERS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MAX_CHIPS = 3;

interface MonthViewProps {
  anchorDate: Date;
  today: Date;
  occurrences: Occurrence[];
  selectedKey: string | null;
  onSelectOccurrence: (occ: Occurrence) => void;
  onCreateAt: (date: Date) => void;
  onShowDay: (date: Date) => void;
}

export function MonthView({
  anchorDate,
  today,
  occurrences,
  selectedKey,
  onSelectOccurrence,
  onCreateAt,
  onShowDay,
}: MonthViewProps) {
  const gridStart = startOfWeek(startOfMonth(anchorDate), 0);
  const days = Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <div className="grid shrink-0 grid-cols-7 border-b border-border/60 bg-neutral-100/60 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground dark:bg-neutral-900/40">
        {WEEKDAY_HEADERS.map((day) => (
          <div key={day} className="px-2 py-1.5 text-center">
            {day}
          </div>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6">
        {days.map((day) => {
          const dayEvents = occurrencesForDay(occurrences, day);
          const visible = dayEvents.slice(0, MAX_CHIPS);
          const extra = dayEvents.length - visible.length;
          const inMonth = isSameMonth(day, anchorDate);
          const isToday = isSameDay(day, today);

          return (
            <div
              key={day.getTime()}
              onClick={() => onCreateAt(day)}
              title="Click to add an event"
              className={`flex min-h-0 cursor-pointer flex-col gap-0.5 overflow-hidden border-b border-r border-border/50 p-1 transition-colors hover:bg-muted/30 ${
                inMonth ? "" : "bg-neutral-950/20"
              }`}
            >
              <div className="flex shrink-0 items-center justify-end">
                <span
                  className={`flex size-5 items-center justify-center rounded-full text-[11px] font-medium tabular-nums ${
                    isToday
                      ? "bg-blue-500 font-semibold text-white"
                      : inMonth
                        ? "text-foreground/85"
                        : "text-muted-foreground/50"
                  }`}
                >
                  {day.getDate()}
                </span>
              </div>

              <div className="flex min-h-0 flex-col gap-[2px] overflow-hidden">
                {visible.map((occ) => {
                  const color = getEventColor(occ);
                  const textColor = getTextColor(color);
                  const selected = selectedKey === occ.occurrenceKey;
                  return (
                    <button
                      key={occ.occurrenceKey}
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onSelectOccurrence(occ);
                      }}
                      style={{ backgroundColor: color, color: textColor }}
                      className={`flex h-[16px] w-full shrink-0 items-center gap-1 overflow-hidden rounded px-1 text-left text-[9.5px] leading-none ${
                        selected ? "ring-2 ring-white/80 dark:ring-white/60" : ""
                      }`}
                    >
                      {!occ.allDay && (
                        <span className="shrink-0 opacity-85">
                          {formatTimeCompact(parseLocal(occ.start))}
                        </span>
                      )}
                      <span className="truncate font-medium">{occ.name}</span>
                    </button>
                  );
                })}
                {extra > 0 && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onShowDay(day);
                    }}
                    className="shrink-0 px-1 text-left text-[9.5px] font-medium text-muted-foreground hover:text-foreground"
                  >
                    +{extra} more
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
