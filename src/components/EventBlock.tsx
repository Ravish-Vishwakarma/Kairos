import { useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import {
  DAY_SECONDS,
  HOUR_HEIGHT,
  MIN_DURATION,
  SNAP_SECONDS,
  clamp,
  formatTimeRange,
  getColor,
  getTextColor,
  type ScheduleEvent,
} from "@/lib/schedule";

const TIMELINE_HEIGHT = HOUR_HEIGHT * 24;

interface EventBlockProps {
  event: ScheduleEvent;
  lane: number;
  lanes: number;
  onChange: (id: number, start: number, duration: number) => void;
  onOpen: (event: ScheduleEvent) => void;
}

interface DragOrigin {
  mode: "move" | "resize";
  startY: number;
  start: number;
  duration: number;
  pointerId: number;
}

export function EventBlock({
  event,
  lane,
  lanes,
  onChange,
  onOpen,
}: EventBlockProps) {
  const [preview, setPreview] = useState<{
    start: number;
    duration: number;
  } | null>(null);
  const originRef = useRef<DragOrigin | null>(null);
  const previewRef = useRef<{ start: number; duration: number } | null>(null);
  const movedRef = useRef(false);

  const shown = preview ? { ...event, ...preview } : event;
  const color = getColor(event.id);
  const textColor = getTextColor(color);

  const widthPct = 100 / lanes;
  const top = (shown.start / DAY_SECONDS) * TIMELINE_HEIGHT;
  const height = Math.max((shown.duration / DAY_SECONDS) * TIMELINE_HEIGHT, 14);
  const style: CSSProperties = {
    top: `${top}px`,
    height: `${height}px`,
    left: `calc(${lane * widthPct}% + 2px)`,
    width: `calc(${widthPct}% - 4px)`,
    backgroundColor: color,
    color: textColor,
  };

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const target = e.target as HTMLElement;
    const mode: DragOrigin["mode"] =
      target.dataset.resize === "true" ? "resize" : "move";
    originRef.current = {
      mode,
      startY: e.clientY,
      start: event.start,
      duration: event.duration,
      pointerId: e.pointerId,
    };
    movedRef.current = false;
    previewRef.current = null;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const origin = originRef.current;
    if (!origin) return;
    const dy = e.clientY - origin.startY;
    if (!movedRef.current && Math.abs(dy) < 4) return;
    movedRef.current = true;

    const deltaSeconds = (dy / HOUR_HEIGHT) * 3600;
    const snappedDelta =
      Math.round(deltaSeconds / SNAP_SECONDS) * SNAP_SECONDS;

    let next: { start: number; duration: number };
    if (origin.mode === "move") {
      const start = clamp(
        origin.start + snappedDelta,
        0,
        DAY_SECONDS - origin.duration,
      );
      next = { start, duration: origin.duration };
    } else {
      const duration = clamp(
        origin.duration + snappedDelta,
        MIN_DURATION,
        DAY_SECONDS - origin.start,
      );
      next = { start: origin.start, duration };
    }
    previewRef.current = next;
    setPreview(next);
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const origin = originRef.current;
    if (!origin) return;
    originRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(origin.pointerId);
    } catch {
      // ignore
    }

    const next = previewRef.current;
    const moved = movedRef.current;
    movedRef.current = false;
    previewRef.current = null;
    setPreview(null);

    if (!moved || !next) {
      onOpen(event);
      return;
    }
    if (next.start !== event.start || next.duration !== event.duration) {
      onChange(event.id, next.start, next.duration);
    }
  }

  function handlePointerCancel(e: ReactPointerEvent<HTMLDivElement>) {
    const origin = originRef.current;
    originRef.current = null;
    movedRef.current = false;
    previewRef.current = null;
    setPreview(null);
    if (origin) {
      try {
        e.currentTarget.releasePointerCapture(origin.pointerId);
      } catch {
        // ignore
      }
    }
  }

  const timeRange = formatTimeRange(shown.start, shown.duration);
  // const showTime = height >= 38;

  return (
    <div
      data-event-block="true"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      style={style}
      className={`absolute z-10 cursor-grab touch-none select-none overflow-hidden rounded-md px-1.5 py-0.5 text-left shadow-sm ring-1 ring-black/10 transition-shadow hover:z-20 hover:shadow-md active:cursor-grabbing dark:ring-white/10 ${preview ? "z-20 opacity-90 shadow-md" : ""
        }`}
    >
      <div
        title={
          shown.description
            ? `${shown.name}\n${shown.description}\n${timeRange}`
            : `${shown.name}\n${timeRange}`
        }
        className={`pointer-events-none flex h-full flex-col overflow-hidden leading-tight ${height < 24 ? "text-[9px]" : "text-[10.5px]"
          }`}
      >
        <span className="truncate font-semibold">{shown.name}</span>
        {shown.description && height >= 30 && (
          <span className="truncate text-[8.5px] opacity-80">
            {shown.description}
          </span>
        )}
        {height >= 44 && (
          <span className="truncate text-[8.5px] tabular-nums opacity-80">
            {timeRange}
          </span>
        )}
      </div>
      <div
        data-resize="true"
        title="Drag to resize"
        className="absolute inset-x-0 bottom-0 z-10 h-1.5 cursor-ns-resize hover:bg-black/15"
      />
    </div>
  );
}
