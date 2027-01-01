import { useEffect, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const HOURS_12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = Array.from({ length: 60 }, (_, minute) => minute);

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function parseTime(value: string): { hours: number; minutes: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return { hours: 9, minutes: 0 };
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return { hours: 9, minutes: 0 };
  return { hours, minutes };
}

function formatDisplay(hours24: number, minutes: number): string {
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 || 12;
  return `${hours12}:${pad2(minutes)} ${period}`;
}

interface TimePickerProps {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}

export function TimePicker({ value, onChange, className }: TimePickerProps) {
  const [open, setOpen] = useState(false);
  const { hours: hours24, minutes } = parseTime(value);
  const period: "AM" | "PM" = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 || 12;

  const hoursRef = useRef<HTMLDivElement>(null);
  const minutesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      const center = (list: HTMLDivElement | null) => {
        if (!list) return;
        const selected = list.querySelector<HTMLElement>(
          '[data-selected="true"]',
        );
        if (!selected) return;
        list.scrollTop =
          selected.offsetTop - list.clientHeight / 2 + selected.clientHeight / 2;
      };
      center(hoursRef.current);
      center(minutesRef.current);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  function setHour12(nextHour12: number) {
    const base = nextHour12 % 12;
    const next24 = period === "PM" ? base + 12 : base;
    onChange(`${pad2(next24)}:${pad2(minutes)}`);
  }

  function setMinute(nextMinute: number) {
    onChange(`${pad2(hours24)}:${pad2(nextMinute)}`);
  }

  function setPeriod(nextPeriod: "AM" | "PM") {
    const base = hours24 % 12;
    const next24 = nextPeriod === "PM" ? base + 12 : base;
    onChange(`${pad2(next24)}:${pad2(minutes)}`);
  }

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(
            "h-8 w-[92px] justify-start gap-1.5 px-2 text-[11px] font-normal tabular-nums",
            className,
          )}
        >
          <Clock className="size-3.5 shrink-0 text-muted-foreground" />
          <span>{formatDisplay(hours24, minutes)}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-auto gap-2 p-2"
        data-tauri-drag-region="false"
      >
        <div className="flex gap-1.5">
          <div className="flex flex-col gap-1">
            <span className="px-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Hour
            </span>
            <div
              ref={hoursRef}
              className="relative h-44 w-11 overflow-y-auto rounded-md border border-border/70 bg-background/50 p-0.5"
            >
              {HOURS_12.map((hour) => {
                const active = hour === hours12;
                return (
                  <button
                    key={hour}
                    type="button"
                    data-selected={active}
                    onClick={() => setHour12(hour)}
                    className={cn(
                      "flex h-7 w-full items-center justify-center rounded text-xs tabular-nums transition-colors",
                      active
                        ? "bg-primary font-semibold text-primary-foreground"
                        : "text-foreground/80 hover:bg-muted",
                    )}
                  >
                    {pad2(hour)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="px-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Minute
            </span>
            <div
              ref={minutesRef}
              className="relative h-44 w-11 overflow-y-auto rounded-md border border-border/70 bg-background/50 p-0.5"
            >
              {MINUTES.map((minute) => {
                const active = minute === minutes;
                return (
                  <button
                    key={minute}
                    type="button"
                    data-selected={active}
                    onClick={() => setMinute(minute)}
                    className={cn(
                      "flex h-7 w-full items-center justify-center rounded text-xs tabular-nums transition-colors",
                      active
                        ? "bg-primary font-semibold text-primary-foreground"
                        : "text-foreground/80 hover:bg-muted",
                    )}
                  >
                    {pad2(minute)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="px-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Period
            </span>
            <div className="flex h-44 w-11 flex-col gap-0.5 rounded-md border border-border/70 bg-background/50 p-0.5">
              {(["AM", "PM"] as const).map((option) => {
                const active = option === period;
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setPeriod(option)}
                    className={cn(
                      "flex h-7 w-full items-center justify-center rounded text-[11px] font-medium transition-colors",
                      active
                        ? "bg-primary font-semibold text-primary-foreground"
                        : "text-foreground/80 hover:bg-muted",
                    )}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          className="h-7 w-full text-[11px]"
          onClick={() => setOpen(false)}
        >
          Done
        </Button>
      </PopoverContent>
    </Popover>
  );
}
