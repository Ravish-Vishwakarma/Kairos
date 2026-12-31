import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Moon, Pin, Plus, Settings, Sun } from "lucide-react";
import {
  DAY_SECONDS,
  HOUR_HEIGHT,
  MIN_DURATION,
  SNAP_SECONDS,
  clamp,
  formatHourLabel,
  formatTime,
  layoutEvents,
  snapDown,
  snapNearest,
  type ScheduleEvent,
} from "@/lib/schedule";
import { EventBlock } from "./EventBlock";
import { EventModal, type ModalState } from "./EventModal";
import { SettingsModal, type AppSettings } from "./SettingsModal";

const TIMELINE_HEIGHT = HOUR_HEIGHT * 24;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

interface DayViewProps {
  events: ScheduleEvent[];
  now: number;
  isDark: boolean;
  settings: AppSettings;
  onAdd: (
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
  onSaveSettings: (title: string, body: string) => Promise<void>;
  onToggleTheme: () => void;
  onPin: () => void;
}

interface Draft {
  start: number;
  end: number;
}

interface CreateDrag {
  anchor: number;
  pointerId: number;
}

export function DayView({
  events,
  now,
  isDark,
  settings,
  onAdd,
  onUpdate,
  onDelete,
  onSaveSettings,
  onToggleTheme,
  onPin,
}: DayViewProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const columnRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<CreateDrag | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const didInitialScroll = useRef(false);

  const layout = useMemo(() => layoutEvents(events), [events]);

  useEffect(() => {
    if (didInitialScroll.current) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    didInitialScroll.current = true;
    const target = Math.max(
      0,
      (now / 3600) * HOUR_HEIGHT - HOUR_HEIGHT * 2,
    );
    scroller.scrollTop = target;
    // Only on first mount; later ticks should not yank the scroll position.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function secondsAt(clientY: number): number {
    const column = columnRef.current;
    if (!column) return 0;
    const rect = column.getBoundingClientRect();
    const ratio = (clientY - rect.top) / rect.height;
    return clamp(ratio * DAY_SECONDS, 0, DAY_SECONDS);
  }

  function handleColumnPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || modal) return;
    const raw = secondsAt(e.clientY);
    const anchor = Math.min(
      snapDown(raw, SNAP_SECONDS),
      DAY_SECONDS - SNAP_SECONDS,
    );
    dragRef.current = { anchor, pointerId: e.pointerId };
    const next: Draft = { start: anchor, end: anchor };
    draftRef.current = next;
    setDraft(next);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }

  function handleColumnPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const snapped = clamp(
      snapNearest(secondsAt(e.clientY), SNAP_SECONDS),
      0,
      DAY_SECONDS,
    );
    const next: Draft = {
      start: Math.min(drag.anchor, snapped),
      end: Math.max(drag.anchor, snapped),
    };
    draftRef.current = next;
    setDraft(next);
  }

  function handleColumnPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(drag.pointerId);
    } catch {
      // ignore
    }

    const rawDraft = draftRef.current;
    let start: number;
    let duration: number;
    if (!rawDraft || rawDraft.end - rawDraft.start < MIN_DURATION) {
      // A simple click or a tiny drag creates a default 30-minute slot.
      duration = 30 * 60;
      start = Math.min(drag.anchor, DAY_SECONDS - duration);
    } else {
      start = rawDraft.start;
      duration = rawDraft.end - rawDraft.start;
    }

    const highlight: Draft = { start, end: start + duration };
    draftRef.current = highlight;
    setDraft(highlight);
    setModal({ mode: "create", start, duration });
  }

  function handleColumnPointerCancel(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    dragRef.current = null;
    draftRef.current = null;
    setDraft(null);
    if (drag) {
      try {
        e.currentTarget.releasePointerCapture(drag.pointerId);
      } catch {
        // ignore
      }
    }
  }

  function closeModal() {
    setModal(null);
    setDraft(null);
    draftRef.current = null;
  }

  function openQuickAdd() {
    if (modal) return;
    const nextBoundary = Math.ceil((now + 1) / 1800) * 1800;
    const duration = 30 * 60;
    const start = clamp(nextBoundary, 0, DAY_SECONDS - duration);
    const highlight: Draft = { start, end: start + duration };
    draftRef.current = highlight;
    setDraft(highlight);
    setModal({ mode: "create", start, duration });
    requestAnimationFrame(() => {
      scrollerRef.current?.scrollTo({
        top: Math.max(0, (start / 3600) * HOUR_HEIGHT - HOUR_HEIGHT),
        behavior: "smooth",
      });
    });
  }

  async function handleCreate(
    name: string,
    description: string,
    start: number,
    duration: number,
  ) {
    await onAdd(name, description, start, duration);
    closeModal();
  }

  async function handleUpdate(
    id: number,
    name: string,
    description: string,
    start: number,
    duration: number,
  ) {
    await onUpdate(id, name, description, start, duration);
    closeModal();
  }

  async function handleDelete(id: number) {
    await onDelete(id);
    closeModal();
  }

  function handleBlockChange(id: number, start: number, duration: number) {
    const target = events.find((event) => event.id === id);
    if (!target) return;
    void onUpdate(
      target.id,
      target.name,
      target.description,
      start,
      duration,
    );
  }

  const date = new Date();
  const weekday = date
    .toLocaleDateString("en-US", { weekday: "short" })
    .toUpperCase();
  const dayNumber = date.getDate();
  const currentTop = (now / DAY_SECONDS) * TIMELINE_HEIGHT;

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden rounded-lg border border-border/60 bg-neutral-50/95 text-foreground dark:bg-neutral-950/95">
      <header
        data-tauri-drag-region
        className="flex shrink-0 items-center gap-2 border-b border-border/60 bg-neutral-100/85 px-2 py-1.5 dark:bg-neutral-900/85"
      >
        <button
          data-tauri-drag-region="false"
          onClick={openQuickAdd}
          title="Add task"
          className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-background/60 text-foreground transition-colors hover:bg-muted dark:bg-input/30"
        >
          <Plus className="size-4" />
        </button>

        <div
          data-tauri-drag-region
          className="flex min-w-0 flex-1 items-center gap-1.5"
        >
          <div data-tauri-drag-region className="flex flex-col items-center">
            <span className="text-[8px] font-bold leading-none tracking-wider text-blue-500 dark:text-blue-400">
              {weekday}
            </span>
            <span className="mt-0.5 flex size-5 items-center justify-center rounded-full bg-blue-500 text-[11px] font-bold leading-none text-white">
              {dayNumber}
            </span>
          </div>
          <span
            data-tauri-drag-region
            className="truncate text-xs font-semibold"
          >
            Today
          </span>
        </div>

        <div
          data-tauri-drag-region="false"
          className="flex shrink-0 items-center gap-1"
        >
          <button
            data-tauri-drag-region="false"
            onClick={onToggleTheme}
            title="Toggle theme"
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-black/10 hover:text-foreground dark:hover:bg-white/10"
          >
            {isDark ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
          </button>
          <button
            data-tauri-drag-region="false"
            onClick={() => setSettingsOpen(true)}
            title="Settings"
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-black/10 hover:text-foreground dark:hover:bg-white/10"
          >
            <Settings className="size-3.5" />
          </button>
          <button
            data-tauri-drag-region="false"
            onClick={onPin}
            title="Pin compact widget"
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-black/10 hover:text-foreground dark:hover:bg-white/10"
          >
            <Pin className="size-3.5" />
          </button>
        </div>
      </header>

      <div
        ref={scrollerRef}
        className="calendar-scroll relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden select-none"
      >
        <div className="relative flex" style={{ height: TIMELINE_HEIGHT }}>
          <div
            className="relative w-11 shrink-0 cursor-crosshair touch-none select-none"
            title="Drag here to create a task at any time"
            onPointerDown={handleColumnPointerDown}
            onPointerMove={handleColumnPointerMove}
            onPointerUp={handleColumnPointerUp}
            onPointerCancel={handleColumnPointerCancel}
          >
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
          </div>

          <div
            ref={columnRef}
            onPointerDown={handleColumnPointerDown}
            onPointerMove={handleColumnPointerMove}
            onPointerUp={handleColumnPointerUp}
            onPointerCancel={handleColumnPointerCancel}
            className="relative flex-1 touch-none border-l border-border/60"
          >
            {HOURS.map((hour) => (
              <div key={hour}>
                <div
                  className="pointer-events-none absolute left-0 right-0 border-t border-border/60"
                  style={{ top: `${hour * HOUR_HEIGHT}px` }}
                />
                {hour < 23 && (
                  <div
                    className="pointer-events-none absolute left-0 right-0 border-t border-dashed border-border/25"
                    style={{ top: `${hour * HOUR_HEIGHT + HOUR_HEIGHT / 2}px` }}
                  />
                )}
              </div>
            ))}

            {layout.map(({ event, lane, lanes }) => (
              <EventBlock
                key={event.id}
                event={event}
                lane={lane}
                lanes={lanes}
                onChange={handleBlockChange}
                onOpen={(selected) => {
                  if (modal) return;
                  setDraft(null);
                  draftRef.current = null;
                  setModal({
                    mode: "edit",
                    id: selected.id,
                    name: selected.name,
                    description: selected.description,
                    start: selected.start,
                    duration: selected.duration,
                  });
                }}
              />
            ))}

            {draft && draft.end > draft.start && (
              <div
                className="pointer-events-none absolute z-20 overflow-hidden rounded-md border border-dashed border-blue-500 bg-blue-500/25 px-1 py-0.5 text-blue-700 dark:text-blue-200"
                style={{
                  top: `${(draft.start / DAY_SECONDS) * TIMELINE_HEIGHT}px`,
                  height: `${Math.max(
                    ((draft.end - draft.start) / DAY_SECONDS) *
                      TIMELINE_HEIGHT,
                    6,
                  )}px`,
                }}
              >
                <span className="block truncate text-[8.5px] font-semibold tabular-nums">
                  {formatTime(draft.start)} – {formatTime(draft.end)}
                </span>
              </div>
            )}

            <div
              className="pointer-events-none absolute left-0 right-0 z-30"
              style={{ top: `${currentTop}px` }}
            >
              <div className="relative border-t-2 border-red-500">
                <span className="absolute -left-[5px] -top-[5px] size-2.5 rounded-full bg-red-500" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {modal && (
        <EventModal
          key={
            modal.mode === "edit"
              ? `edit-${modal.id}`
              : `create-${modal.start}-${modal.duration}`
          }
          modal={modal}
          onCancel={closeModal}
          onCreate={handleCreate}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          initial={settings}
          onCancel={() => setSettingsOpen(false)}
          onSave={async (title, body) => {
            await onSaveSettings(title, body);
            setSettingsOpen(false);
          }}
        />
      )}
    </div>
  );
}
