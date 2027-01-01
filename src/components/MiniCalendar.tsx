import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  addDays,
  formatMonthYear,
  getEventColor,
  isSameDay,
  isSameMonth,
  occurrencesForDay,
  startOfMonth,
  startOfWeek,
  type Occurrence,
} from "@/lib/schedule";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

interface MiniCalendarProps {
  month: Date;
  anchorDate: Date;
  today: Date;
  occurrences: Occurrence[];
  onMonthChange: (delta: number) => void;
  onSelectDate: (date: Date) => void;
}

export function MiniCalendar({
  month,
  anchorDate,
  today,
  occurrences,
  onMonthChange,
  onSelectDate,
}: MiniCalendarProps) {
  const monthStart = startOfMonth(month);
  const gridStart = startOfWeek(monthStart, 0);
  const days = Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="px-1 text-[11px] font-semibold text-foreground/90">
          {formatMonthYear(monthStart)}
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onMonthChange(-1)}
            title="Previous month"
            className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          >
            <ChevronLeft className="size-3" />
          </button>
          <button
            type="button"
            onClick={() => onMonthChange(1)}
            title="Next month"
            className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          >
            <ChevronRight className="size-3" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 text-center text-[8.5px] font-medium text-muted-foreground">
        {WEEKDAYS.map((day) => (
          <span key={day} className="py-0.5">
            {day}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-y-0.5">
        {days.map((day) => {
          const inMonth = isSameMonth(day, monthStart);
          const isToday = isSameDay(day, today);
          const isSelected = isSameDay(day, anchorDate);
          const dayEvents = occurrencesForDay(occurrences, day);
          const dotColors = Array.from(
            new Set(dayEvents.map((occ) => getEventColor(occ))),
          ).slice(0, 3);
          return (
            <button
              key={day.getTime()}
              type="button"
              onClick={() => onSelectDate(day)}
              className="group relative flex h-7 flex-col items-center justify-center"
            >
              <span
                className={`flex size-6 items-center justify-center rounded-full text-[10px] tabular-nums transition-colors ${
                  isToday
                    ? "bg-blue-500 font-semibold text-white"
                    : isSelected
                      ? "bg-blue-500/20 font-semibold text-blue-300 ring-1 ring-blue-500/60"
                      : inMonth
                        ? "text-foreground/85 group-hover:bg-muted/60"
                        : "text-muted-foreground/40 group-hover:bg-muted/40"
                }`}
              >
                {day.getDate()}
              </span>
              <span className="absolute bottom-0 flex gap-[2px]">
                {dotColors.map((color) => (
                  <span
                    key={color}
                    className="size-[3px] rounded-full"
                    style={{ backgroundColor: color }}
                  />
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
