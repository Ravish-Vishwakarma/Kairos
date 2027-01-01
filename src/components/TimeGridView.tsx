import { useEffect, useMemo, useRef, useState } from "react";
import type {
  PointerEvent as ReactPointerEvent,
  RefObject,
} from "react";
import {
  DAY_MS,
  HOUR_HEIGHT,
  MIN_DURATION_MINUTES,
  SNAP_MINUTES,
  addDays,
  clamp,
  dateKey,
  dateTimeWithMinutes,
  formatHourLabel,
  formatShortWeekday,
  formatTime,
  formatTimeRange,
  getEventColor,
  getTextColor,
  isSameDay,
  layoutDayOccurrences,
  parseLocal,
  startOfDay,
  toLocalIso,
  type Occurrence,
} from "@/lib/schedule";

const TIMELINE_HEIGHT = HOUR_HEIGHT * 24;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

interface TimeGridViewProps {
  days: Date[];
  occurrences: Occurrence[];
  now: Date;
  selectedKey: string | null;
  onSelectOccurrence: (occ: Occurrence) => void;
  onCreateRange: (
    date: Date,
    startMinutes: number,
    endMinutes: number,
  ) => void;
  onMoveOccurrence: (
    occ: Occurrence,
    newStartIso: string,
    newDurationSeconds: number,
  ) => void;
  onCreateAllDay: (date: Date) => void;
  onPickDay: (date: Date) => void;
}

interface Draft {
  dayIndex: number;
  startMinutes: number;
  endMinutes: number;
}

interface CreateDrag {
  dayIndex: number;
  anchor: number;
  pointerId: number;
}

function minutesToLabel(day: Date, minutes: number): string {
  return formatTime(dateTimeWithMinutes(day, minutes));
}

export function TimeGridView({
  days,
  occurrences,
  now,
  selectedKey,
  onSelectOccurrence,
  onCreateRange,
  onMoveOccurrence,
  onCreateAllDay,
  onPickDay,
}: TimeGridViewProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [scrollbarWidth, setScrollbarWidth] = useState(0);
  const dragRef = useRef<CreateDrag | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  const didInitialScroll = useRef(false);

  const gridStyle = useMemo(
    () => ({
      gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
    }),
    [days.length],
  );

  // The timeline scrolls vertically, so its scrollbar narrows the day columns
  // relative to the sticky header and all-day rows. Reserve the same gutter in
  // those rows so every column boundary lines up.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const measure = () => {
      const width = scroller.offsetWidth - scroller.clientWidth;
      setScrollbarWidth(width > 0 ? width : 0);
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (didInitialScroll.current) return;
    didInitialScroll.current = true;
    const scroller = scrollRef.current;
    if (!scroller) return;
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const target = (nowMinutes / 60) * HOUR_HEIGHT - HOUR_HEIGHT * 2;
    scroller.scrollTop = Math.max(0, target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function minutesAt(
    column: HTMLDivElement,
    clientY: number,
  ): number {
    const rect = column.getBoundingClientRect();
    if (rect.height <= 0) return 0;
    const ratio = (clientY - rect.top) / rect.height;
    return clamp(ratio * 1440, 0, 1440);
  }

  function handleColumnPointerDown(
    dayIndex: number,
    event: ReactPointerEvent<HTMLDivElement>,
  ) {
    if (event.button !== 0) return;
    const column = event.currentTarget;
    const raw = minutesAt(column, event.clientY);
    const anchor = Math.min(
      Math.floor(raw / SNAP_MINUTES) * SNAP_MINUTES,
      1440 - SNAP_MINUTES,
    );
    dragRef.current = { dayIndex, anchor, pointerId: event.pointerId };
    const next: Draft = { dayIndex, startMinutes: anchor, endMinutes: anchor };
    draftRef.current = next;
    setDraft(next);
    try {
      column.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }
  }

  function handleColumnPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const raw = minutesAt(event.currentTarget, event.clientY);
    const snapped = clamp(
      Math.round(raw / SNAP_MINUTES) * SNAP_MINUTES,
      0,
      1440,
    );
    const next: Draft = {
      dayIndex: drag.dayIndex,
      startMinutes: Math.min(drag.anchor, snapped),
      endMinutes: Math.max(drag.anchor, snapped),
    };
    draftRef.current = next;
    setDraft(next);
  }

  function handleColumnPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(drag.pointerId);
    } catch {
      // ignore
    }
    const rawDraft = draftRef.current;
    draftRef.current = null;
    setDraft(null);

    let startMinutes: number;
    let durationMinutes: number;
    if (
      !rawDraft ||
      rawDraft.endMinutes - rawDraft.startMinutes < MIN_DURATION_MINUTES
    ) {
      durationMinutes = 60;
      startMinutes = Math.min(drag.anchor, 1440 - durationMinutes);
    } else {
      startMinutes = rawDraft.startMinutes;
      durationMinutes = rawDraft.endMinutes - rawDraft.startMinutes;
    }
    const day = days[drag.dayIndex];
    if (day) {
      onCreateRange(day, startMinutes, startMinutes + durationMinutes);
    }
  }

  function handleColumnPointerCancel(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    dragRef.current = null;
    draftRef.current = null;
    setDraft(null);
    if (drag) {
      try {
        event.currentTarget.releasePointerCapture(drag.pointerId);
      } catch {
        // ignore
      }
    }
  }

  const allDayBars = useMemo(() => {
    const items: { occ: Occurrence; startIdx: number; endIdx: number }[] = [];
    for (const occ of occurrences) {
      if (!occ.allDay) continue;
      const start = parseLocal(occ.start).getTime();
      const end = parseLocal(occ.end).getTime();
      let startIdx = -1;
      let endIdx = -1;
      days.forEach((day, index) => {
        const dayStart = startOfDay(day).getTime();
        const dayEnd = dayStart + DAY_MS;
        if (start < dayEnd && end > dayStart) {
          if (startIdx === -1) startIdx = index;
          endIdx = index;
        }
      });
      if (startIdx !== -1) {
        items.push({ occ, startIdx, endIdx });
      }
    }
    items.sort(
      (a, b) =>
        a.startIdx - b.startIdx ||
        b.endIdx - a.endIdx ||
        a.occ.name.localeCompare(b.occ.name),
    );
    const laneEnds: number[] = [];
    const bars = items.map((item) => {
      let lane = laneEnds.findIndex((end) => end < item.startIdx);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(item.endIdx);
      } else {
        laneEnds[lane] = item.endIdx;
      }
      return { ...item, lane };
    });
    return { bars, laneCount: laneEnds.length };
  }, [occurrences, days]);

  const allDayHeight = Math.max(26, allDayBars.laneCount * 20 + 6);
  const nowMinutes =
    now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const todayInGrid = days.some((day) => isSameDay(day, now));

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <div
        className="flex shrink-0 border-b border-border/60 bg-neutral-100/60 dark:bg-neutral-900/40"
        style={{ paddingRight: `${scrollbarWidth}px` }}
      >
        <div className="w-14 shrink-0" />
        <div className="grid flex-1" style={gridStyle}>
          {days.map((day) => {
            const isToday = isSameDay(day, now);
            return (
              <button
                key={day.getTime()}
                type="button"
                onClick={() => onPickDay(day)}
                title="Open day view"
                className="flex flex-col items-center gap-0.5 border-l border-border/40 py-1.5 transition-colors hover:bg-muted/40"
              >
                <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  {formatShortWeekday(day)}
                </span>
                <span
                  className={`flex size-7 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums ${
                    isToday ? "bg-blue-500 text-white" : "text-foreground/90"
                  }`}
                >
                  {day.getDate()}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div
        className="flex shrink-0 border-b border-border/60"
        style={{ paddingRight: `${scrollbarWidth}px` }}
      >
        <div className="flex w-14 shrink-0 items-start justify-end pr-1.5 pt-1 text-[8.5px] text-muted-foreground">
          All-day
        </div>
        <div
          className="relative flex-1"
          style={{ height: `${allDayHeight}px` }}
        >
          <div className="absolute inset-0 grid" style={gridStyle}>
            {days.map((day) => (
              <div
                key={day.getTime()}
                onClick={() => onCreateAllDay(day)}
                title="Click to add an all-day event"
                className="cursor-pointer border-l border-border/40 transition-colors hover:bg-muted/20"
              />
            ))}
          </div>
          {allDayBars.bars.map((bar) => {
            const color = getEventColor(bar.occ);
            const textColor = getTextColor(color);
            const selected = selectedKey === bar.occ.occurrenceKey;
            const left = (bar.startIdx / days.length) * 100;
            const width = ((bar.endIdx - bar.startIdx + 1) / days.length) * 100;
            return (
              <button
                key={bar.occ.occurrenceKey}
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectOccurrence(bar.occ);
                }}
                style={{
                  left: `calc(${left}% + 2px)`,
                  width: `calc(${width}% - 4px)`,
                  top: `${bar.lane * 18 + 3}px`,
                  height: "16px",
                  backgroundColor: color,
                  color: textColor,
                }}
                className={`absolute z-10 flex items-center overflow-hidden rounded px-1 text-left text-[10px] font-medium leading-none shadow-sm ${
                  selected ? "ring-2 ring-white/80 dark:ring-white/60" : ""
                }`}
              >
                <span className="truncate">{bar.occ.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div
        ref={scrollRef}
        className="calendar-scroll relative min-h-0 flex-1 select-none overflow-y-auto overflow-x-hidden"
      >
        <div className="flex" style={{ height: TIMELINE_HEIGHT }}>
          <div className="relative w-14 shrink-0">
            {HOURS.map((hour) => (
              <span
                key={hour}
                className="pointer-events-none absolute right-1.5 text-[9px] font-medium tabular-nums text-muted-foreground"
                style={{
                  top: `${hour * HOUR_HEIGHT}px`,
                  transform:
                    hour === 0 ? "translateY(3px)" : "translateY(-50%)",
                }}
              >
                {formatHourLabel(hour)}
              </span>
            ))}
            {todayInGrid && (
              <span
                className="pointer-events-none absolute right-1 z-40 -translate-y-1/2 rounded bg-red-500 px-0.5 text-[8px] font-semibold leading-tight text-white"
                style={{ top: `${(nowMinutes / 60) * HOUR_HEIGHT}px` }}
              >
                {formatTime(now)}
              </span>
            )}
          </div>

          <div className="relative flex-1" style={{ height: TIMELINE_HEIGHT }}>
            {HOURS.map((hour) => (
              <div key={hour}>
                <div
                  className="pointer-events-none absolute left-0 right-0 border-t border-border/50"
                  style={{ top: `${hour * HOUR_HEIGHT}px` }}
                />
                {hour < 23 && (
                  <div
                    className="pointer-events-none absolute left-0 right-0 border-t border-dashed border-border/20"
                    style={{
                      top: `${hour * HOUR_HEIGHT + HOUR_HEIGHT / 2}px`,
                    }}
                  />
                )}
              </div>
            ))}

            <div
              ref={columnsRef}
              className="absolute inset-0 grid"
              style={gridStyle}
            >
              {days.map((day, dayIndex) => {
                const segments = layoutDayOccurrences(occurrences, day);
                const isToday = isSameDay(day, now);
                return (
                  <div
                    key={day.getTime()}
                    onPointerDown={(event) =>
                      handleColumnPointerDown(dayIndex, event)
                    }
                    onPointerMove={handleColumnPointerMove}
                    onPointerUp={handleColumnPointerUp}
                    onPointerCancel={handleColumnPointerCancel}
                    className="relative h-full touch-none border-l border-border/40"
                  >
                    {isToday && (
                      <div
                        className="pointer-events-none absolute left-0 right-0 z-30"
                        style={{
                          top: `${(nowMinutes / 60) * HOUR_HEIGHT}px`,
                        }}
                      >
                        <div className="relative border-t-2 border-red-500">
                          <span className="absolute -left-[5px] -top-[5px] size-2.5 rounded-full bg-red-500" />
                        </div>
                      </div>
                    )}

                    {segments.map((segment) => {
                      const occ = segment.occurrence;
                      const startD = parseLocal(occ.start);
                      const endD = parseLocal(occ.end);
                      const startKey = dateKey(startD);
                      const endKey = dateKey(endD);
                      const endsAtMidnightNextDay =
                        endD.getHours() === 0 &&
                        endD.getMinutes() === 0 &&
                        endD.getSeconds() === 0 &&
                        endKey === dateKey(addDays(startD, 1));
                      const dragEnabled =
                        startKey === dateKey(day) &&
                        (startKey === endKey || endsAtMidnightNextDay);
                      return (
                        <TimeEventBlock
                          key={occ.occurrenceKey}
                          occurrence={occ}
                          day={day}
                          startMinutes={segment.startMinutes}
                          endMinutes={segment.endMinutes}
                          lane={segment.lane}
                          lanes={segment.lanes}
                          dayIndex={dayIndex}
                          daysCount={days.length}
                          columnsRef={columnsRef}
                          selected={selectedKey === occ.occurrenceKey}
                          dragEnabled={dragEnabled}
                          onSelect={onSelectOccurrence}
                          onMove={onMoveOccurrence}
                        />
                      );
                    })}

                    {draft &&
                      draft.dayIndex === dayIndex &&
                      draft.endMinutes > draft.startMinutes && (
                        <div
                          className="pointer-events-none absolute z-20 overflow-hidden rounded-md border border-dashed border-blue-500 bg-blue-500/25 px-1 py-0.5 text-blue-700 dark:text-blue-200"
                          style={{
                            top: `${(draft.startMinutes / 60) * HOUR_HEIGHT}px`,
                            height: `${Math.max(
                              ((draft.endMinutes - draft.startMinutes) / 60) *
                                HOUR_HEIGHT,
                              10,
                            )}px`,
                          }}
                        >
                          <span className="block truncate text-[8.5px] font-semibold tabular-nums">
                            {minutesToLabel(day, draft.startMinutes)} –{" "}
                            {minutesToLabel(day, draft.endMinutes)}
                          </span>
                        </div>
                      )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface TimeEventBlockProps {
  occurrence: Occurrence;
  day: Date;
  startMinutes: number;
  endMinutes: number;
  lane: number;
  lanes: number;
  dayIndex: number;
  daysCount: number;
  columnsRef: RefObject<HTMLDivElement | null>;
  selected: boolean;
  dragEnabled: boolean;
  onSelect: (occ: Occurrence) => void;
  onMove: (occ: Occurrence, newStartIso: string, newDurationSeconds: number) => void;
}

interface DragOrigin {
  mode: "move" | "resize";
  pointerId: number;
  startX: number;
  startY: number;
  startMinutes: number;
  durationMinutes: number;
  moved: boolean;
}

function TimeEventBlock({
  occurrence,
  day,
  startMinutes,
  endMinutes,
  lane,
  lanes,
  dayIndex,
  daysCount,
  columnsRef,
  selected,
  dragEnabled,
  onSelect,
  onMove,
}: TimeEventBlockProps) {
  const [preview, setPreview] = useState<{
    startMinutes: number;
    durationMinutes: number;
  } | null>(null);
  const originRef = useRef<DragOrigin | null>(null);
  const previewRef = useRef<{
    startMinutes: number;
    durationMinutes: number;
    dayDelta: number;
  } | null>(null);

  const color = getEventColor(occurrence);
  const textColor = getTextColor(color);
  const shownStart = preview ? preview.startMinutes : startMinutes;
  const shownDuration = preview
    ? preview.durationMinutes
    : endMinutes - startMinutes;
  const top = (shownStart / 60) * HOUR_HEIGHT;
  const height = Math.max((shownDuration / 60) * HOUR_HEIGHT, 16);
  const widthPct = 100 / Math.max(1, lanes);

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.stopPropagation();
    if (!dragEnabled) {
      onSelect(occurrence);
      return;
    }
    const target = event.target as HTMLElement;
    const mode: DragOrigin["mode"] =
      target.dataset.resize === "true" ? "resize" : "move";
    originRef.current = {
      mode,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startMinutes,
      durationMinutes: endMinutes - startMinutes,
      moved: false,
    };
    previewRef.current = null;
    setPreview(null);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const origin = originRef.current;
    if (!origin) return;
    const dx = event.clientX - origin.startX;
    const dy = event.clientY - origin.startY;
    if (!origin.moved && Math.hypot(dx, dy) < 4) return;
    origin.moved = true;

    const deltaMinutesRaw = (dy / HOUR_HEIGHT) * 60;
    const snapped =
      Math.round(deltaMinutesRaw / SNAP_MINUTES) * SNAP_MINUTES;

    let next: { startMinutes: number; durationMinutes: number; dayDelta: number };
    if (origin.mode === "move") {
      let dayDelta = 0;
      if (daysCount > 1) {
        const rect = columnsRef.current?.getBoundingClientRect();
        const columnWidth = rect ? rect.width / daysCount : 0;
        if (columnWidth > 0) {
          dayDelta = clamp(
            Math.round(dx / columnWidth),
            -dayIndex,
            daysCount - 1 - dayIndex,
          );
        }
      }
      const start = clamp(
        origin.startMinutes + snapped,
        0,
        Math.max(0, 1440 - origin.durationMinutes),
      );
      next = {
        startMinutes: start,
        durationMinutes: origin.durationMinutes,
        dayDelta,
      };
    } else {
      const duration = clamp(
        origin.durationMinutes + snapped,
        MIN_DURATION_MINUTES,
        Math.max(MIN_DURATION_MINUTES, 1440 - origin.startMinutes),
      );
      next = {
        startMinutes: origin.startMinutes,
        durationMinutes: duration,
        dayDelta: 0,
      };
    }
    previewRef.current = next;
    setPreview({
      startMinutes: next.startMinutes,
      durationMinutes: next.durationMinutes,
    });
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const origin = originRef.current;
    if (!origin) return;
    originRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(origin.pointerId);
    } catch {
      // ignore
    }
    const next = previewRef.current;
    previewRef.current = null;
    setPreview(null);

    if (!origin.moved || !next) {
      onSelect(occurrence);
      return;
    }
    const changed =
      next.startMinutes !== origin.startMinutes ||
      next.durationMinutes !== origin.durationMinutes ||
      next.dayDelta !== 0;
    if (!changed) return;
    const targetDate = addDays(startOfDay(day), next.dayDelta);
    const newStart = dateTimeWithMinutes(targetDate, next.startMinutes);
    onMove(occurrence, toLocalIso(newStart), next.durationMinutes * 60);
  }

  function handlePointerCancel(event: ReactPointerEvent<HTMLDivElement>) {
    const origin = originRef.current;
    originRef.current = null;
    previewRef.current = null;
    setPreview(null);
    if (origin) {
      try {
        event.currentTarget.releasePointerCapture(origin.pointerId);
      } catch {
        // ignore
      }
    }
  }

  const timeLabel = formatTimeRange(parseLocal(occurrence.start), parseLocal(occurrence.end));

  return (
    <div
      data-event-block="true"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      title={`${occurrence.name}\n${timeLabel}${
        occurrence.location ? `\n${occurrence.location}` : ""
      }`}
      style={{
        top: `${top}px`,
        height: `${height}px`,
        left: `calc(${lane * widthPct}% + 1px)`,
        width: `calc(${widthPct}% - 2px)`,
        backgroundColor: color,
        color: textColor,
      }}
      className={`absolute z-10 overflow-hidden rounded-md px-1.5 py-0.5 text-left shadow-sm ring-1 ring-black/10 transition-shadow hover:z-20 hover:shadow-md dark:ring-white/10 ${
        dragEnabled ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
      } ${preview ? "z-20 opacity-90 shadow-md" : ""} ${
        selected ? "ring-2 ring-white/80 dark:ring-white/70" : ""
      }`}
    >
      <div
        className={`pointer-events-none flex h-full flex-col overflow-hidden leading-tight ${
          height < 24 ? "text-[9px]" : "text-[10.5px]"
        }`}
      >
        <span className="truncate font-semibold">{occurrence.name}</span>
        {height >= 34 && (
          <span className="truncate text-[8.5px] tabular-nums opacity-85">
            {timeLabel}
          </span>
        )}
        {height >= 54 && occurrence.location && (
          <span className="truncate text-[8.5px] opacity-80">
            {occurrence.location}
          </span>
        )}
      </div>
      {dragEnabled && (
        <div
          data-resize="true"
          title="Drag to resize"
          className="absolute inset-x-0 bottom-0 z-10 h-1.5 cursor-ns-resize hover:bg-black/15"
        />
      )}
    </div>
  );
}
