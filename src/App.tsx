import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { EventDetailPanel } from "./components/EventDetailPanel";
import { EventModal, type EventModalState } from "./components/EventModal";
import { Header, type ViewMode } from "./components/Header";
import { MonthView } from "./components/MonthView";
import { ScheduleView } from "./components/ScheduleView";
import {
  DEFAULT_SETTINGS,
  SettingsModal,
  type AppSettings,
} from "./components/SettingsModal";
import { Sidebar } from "./components/Sidebar";
import { TimeGridView } from "./components/TimeGridView";
import {
  addDays,
  addMonths,
  isSameMonth,
  parseLocal,
  startOfDay,
  startOfMonth,
  startOfWeek,
  toLocalIso,
  type EventInput,
  type EventRecord,
  type Occurrence,
} from "./lib/schedule";
import "./App.css";

function App() {
  const [view, setView] = useState<ViewMode>("month");
  const [anchorDate, setAnchorDate] = useState(() => startOfDay(new Date()));
  const [miniMonth, setMiniMonth] = useState(() => startOfMonth(new Date()));
  const [now, setNow] = useState(() => new Date());
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [modal, setModal] = useState<EventModalState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [refreshTick, setRefreshTick] = useState(0);
  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem("theme");
    return saved ? saved === "dark" : true;
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem("sidebar-collapsed") === "true",
  );

  useEffect(() => {
    localStorage.setItem("sidebar-collapsed", sidebarCollapsed ? "true" : "false");
  }, [sidebarCollapsed]);

  const refresh = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
    if (isTauri()) {
      void emit("calendar-changed").catch((error) => {
        console.error("Failed to notify windows about calendar changes", error);
      });
    }
  }, []);

  const fetchSettings = useCallback(async () => {
    try {
      const data = await invoke<AppSettings>("get_settings");
      setSettings(data);
    } catch (error) {
      console.error("Failed to load settings", error);
    }
  }, []);

  useEffect(() => {
    void fetchSettings();
  }, [fetchSettings]);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.closest("input, textarea, select") || target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
    };
    document.addEventListener("contextmenu", handler);
    return () => document.removeEventListener("contextmenu", handler);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    localStorage.setItem("theme", isDark ? "dark" : "light");
    if (isTauri()) {
      void emit("theme-changed", { dark: isDark }).catch((error) => {
        console.error("Failed to notify windows about theme changes", error);
      });
    }
  }, [isDark]);

  useEffect(() => {
    let unlisten: Promise<() => void> | null = null;
    try {
      unlisten = listen<{ now: string; nowMs: number }>(
        "clock-tick",
        (event) => {
          if (typeof event.payload?.nowMs === "number") {
            setNow(new Date(event.payload.nowMs));
          }
        },
      );
      void unlisten.catch((error) => {
        console.error("Failed to listen for clock ticks", error);
      });
    } catch (error) {
      console.error("Failed to listen for clock ticks", error);
    }
    const interval = window.setInterval(() => setNow(new Date()), 1000);
    return () => {
      window.clearInterval(interval);
      if (unlisten) {
        void unlisten
          .then((fn) => fn())
          .catch(() => {
            // Listener never registered (e.g. outside Tauri).
          });
      }
    };
  }, []);

  const mainRange = useMemo(() => {
    if (view === "month") {
      const start = startOfWeek(startOfMonth(anchorDate), 0);
      return { start, end: addDays(start, 42) };
    }
    if (view === "week") {
      const start = startOfWeek(anchorDate, 0);
      return { start, end: addDays(start, 7) };
    }
    if (view === "day") {
      const start = startOfDay(anchorDate);
      return { start, end: addDays(start, 1) };
    }
    const start = startOfDay(anchorDate);
    return { start, end: addDays(start, 60) };
  }, [view, anchorDate]);

  const miniRange = useMemo(() => {
    const start = startOfWeek(startOfMonth(miniMonth), 0);
    return { start, end: addDays(start, 42) };
  }, [miniMonth]);

  const fetchRange = useMemo(() => {
    const startMs = Math.min(
      mainRange.start.getTime(),
      miniRange.start.getTime(),
    );
    const endMs = Math.max(mainRange.end.getTime(), miniRange.end.getTime());
    return { start: new Date(startMs), end: new Date(endMs) };
  }, [mainRange, miniRange]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await invoke<Occurrence[]>("get_occurrences", {
          rangeStart: toLocalIso(fetchRange.start),
          rangeEnd: toLocalIso(fetchRange.end),
        });
        if (!cancelled) setOccurrences(data);
      } catch (error) {
        console.error("Failed to load occurrences", error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchRange, refreshTick]);

  useEffect(() => {
    setMiniMonth((prev) =>
      isSameMonth(prev, anchorDate) ? prev : startOfMonth(anchorDate),
    );
  }, [anchorDate]);

  useEffect(() => {
    if (!selectedKey) return;
    if (!occurrences.some((occ) => occ.occurrenceKey === selectedKey)) {
      setSelectedKey(null);
    }
  }, [occurrences, selectedKey]);

  const today = startOfDay(now);

  const visibleDays = useMemo(() => {
    if (view === "week") {
      const start = startOfWeek(anchorDate, 0);
      return Array.from({ length: 7 }, (_, index) => addDays(start, index));
    }
    if (view === "day") {
      return [startOfDay(anchorDate)];
    }
    return [];
  }, [view, anchorDate]);

  const selectedOccurrence = useMemo(
    () =>
      selectedKey
        ? (occurrences.find((occ) => occ.occurrenceKey === selectedKey) ?? null)
        : null,
    [occurrences, selectedKey],
  );

  const scheduleOccurrences = useMemo(() => {
    if (view !== "schedule") return occurrences;
    const startMs = mainRange.start.getTime();
    const endMs = mainRange.end.getTime();
    return occurrences.filter((occ) => {
      const start = parseLocal(occ.start).getTime();
      const end = parseLocal(occ.end).getTime();
      return start < endMs && end > startMs;
    });
  }, [occurrences, view, mainRange]);

  function goToToday() {
    const current = new Date();
    const start = startOfDay(current);
    setNow(current);
    setAnchorDate(start);
    setMiniMonth(startOfMonth(start));
  }

  function navigate(delta: number) {
    setAnchorDate((prev) => {
      if (view === "month") return addMonths(prev, delta);
      if (view === "week" || view === "schedule") {
        return addDays(prev, delta * 7);
      }
      return addDays(prev, delta);
    });
  }

  function handleViewChange(next: ViewMode) {
    setView(next);
  }

  function handleSelectDate(date: Date) {
    const normalized = startOfDay(date);
    setAnchorDate(normalized);
    setMiniMonth(startOfMonth(normalized));
  }

  function handleShowDay(date: Date) {
    handleSelectDate(date);
    setView("day");
  }

  function openCreate(
    date: Date,
    options?: {
      startMinutes?: number;
      durationMinutes?: number;
      allDay?: boolean;
    },
  ) {
    setModal({
      mode: "create",
      date: startOfDay(date),
      startMinutes: options?.startMinutes ?? 9 * 60,
      durationMinutes: options?.durationMinutes ?? 60,
      allDay: options?.allDay ?? false,
    });
  }

  async function handleCreate(input: EventInput) {
    await invoke<number>("create_event", { input });
    refresh();
  }

  async function handleUpdateAll(id: number, input: EventInput) {
    await invoke("update_event", { id, input });
    refresh();
  }

  async function handleUpdateOccurrence(
    eventId: number,
    occurrenceStart: string,
    input: EventInput,
  ) {
    await invoke("update_occurrence", { eventId, occurrenceStart, input });
    refresh();
  }

  async function handleDeleteAll(id: number) {
    await invoke("delete_event", { id });
    setSelectedKey(null);
    refresh();
  }

  async function handleDeleteOccurrence(
    eventId: number,
    occurrenceStart: string,
  ) {
    await invoke("delete_occurrence", { eventId, occurrenceStart });
    setSelectedKey(null);
    refresh();
  }

  async function handlePanelEdit(
    occ: Occurrence,
    scope: "occurrence" | "all",
  ) {
    if (occ.recurring && scope === "occurrence") {
      setModal({ mode: "edit-occurrence", occurrence: occ });
      return;
    }
    try {
      const master = await invoke<EventRecord>("get_event", {
        id: occ.eventId,
      });
      setModal({ mode: "edit-all", master });
    } catch (error) {
      console.error("Failed to load event", error);
    }
  }

  async function handlePanelDelete(
    occ: Occurrence,
    scope: "occurrence" | "all",
  ) {
    try {
      if (occ.recurring && scope === "occurrence") {
        await invoke("delete_occurrence", {
          eventId: occ.eventId,
          occurrenceStart: occ.originalStart ?? occ.start,
        });
      } else {
        await invoke("delete_event", { id: occ.eventId });
      }
      setSelectedKey(null);
      refresh();
    } catch (error) {
      console.error("Failed to delete event", error);
    }
  }

  async function handleMoveOccurrence(
    occ: Occurrence,
    newStartIso: string,
    newDurationSeconds: number,
  ) {
    const input: EventInput = {
      name: occ.name,
      description: occ.description,
      location: occ.location,
      color: occ.color,
      start: newStartIso,
      duration: Math.max(60, Math.round(newDurationSeconds)),
      allDay: false,
      rrule: occ.recurring ? occ.rrule : "",
      reminderMinutes: occ.reminderMinutes,
    };
    try {
      if (occ.recurring) {
        await invoke("update_occurrence", {
          eventId: occ.eventId,
          occurrenceStart: occ.originalStart ?? occ.start,
          input,
        });
      } else {
        await invoke("update_event", { id: occ.eventId, input });
      }
      refresh();
    } catch (error) {
      console.error("Failed to move event", error);
    }
  }

  async function handleSaveSettings(title: string, body: string) {
    const saved = await invoke<AppSettings>("save_settings", { title, body });
    setSettings(saved);
    setSettingsOpen(false);
  }

  async function handleDataImported(
    theme: string | null,
  ): Promise<AppSettings | null> {
    if (theme === "dark") setIsDark(true);
    else if (theme === "light") setIsDark(false);
    let loaded: AppSettings | null = null;
    try {
      loaded = await invoke<AppSettings>("get_settings");
      setSettings(loaded);
    } catch (error) {
      console.error("Failed to reload settings", error);
    }
    setSelectedKey(null);
    refresh();
    return loaded;
  }

  async function handleShowPinned() {
    if (!isTauri()) return;
    try {
      await invoke("show_pinned_widget");
    } catch (error) {
      console.error("Failed to show pinned widget", error);
    }
  }

  return (
    <div className="relative flex h-dvh w-full overflow-hidden rounded-xl border border-border/70 bg-background text-foreground shadow-2xl">
      {!sidebarCollapsed && (
        <Sidebar
          miniMonth={miniMonth}
          anchorDate={anchorDate}
          today={today}
          occurrences={occurrences}
          onMiniMonthChange={(delta) =>
            setMiniMonth((prev) => addMonths(prev, delta))
          }
          onSelectDate={handleSelectDate}
          onCreateClick={() => openCreate(anchorDate)}
          onOpenSettings={() => setSettingsOpen(true)}
          isDark={isDark}
          onToggleTheme={() => setIsDark((prev) => !prev)}
          onPin={handleShowPinned}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          view={view}
          anchorDate={anchorDate}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
          onViewChange={handleViewChange}
          onPrev={() => navigate(-1)}
          onNext={() => navigate(1)}
          onToday={goToToday}
        />

        <div className="flex min-h-0 flex-1">
          <main className="flex min-w-0 flex-1 flex-col select-none">
            {view === "month" && (
              <MonthView
                anchorDate={anchorDate}
                today={today}
                occurrences={occurrences}
                selectedKey={selectedKey}
                onSelectOccurrence={(occ) => setSelectedKey(occ.occurrenceKey)}
                onCreateAt={(date) => openCreate(date)}
                onShowDay={handleShowDay}
              />
            )}
            {(view === "week" || view === "day") && (
              <TimeGridView
                days={visibleDays}
                occurrences={occurrences}
                now={now}
                selectedKey={selectedKey}
                onSelectOccurrence={(occ) => setSelectedKey(occ.occurrenceKey)}
                onCreateRange={(date, startMinutes, endMinutes) =>
                  openCreate(date, {
                    startMinutes,
                    durationMinutes: Math.max(15, endMinutes - startMinutes),
                  })
                }
                onMoveOccurrence={handleMoveOccurrence}
                onCreateAllDay={(date) => openCreate(date, { allDay: true })}
                onPickDay={handleShowDay}
              />
            )}
            {view === "schedule" && (
              <ScheduleView
                occurrences={scheduleOccurrences}
                today={today}
                selectedKey={selectedKey}
                onSelectOccurrence={(occ) => setSelectedKey(occ.occurrenceKey)}
              />
            )}
          </main>

          {selectedOccurrence && (
            <EventDetailPanel
              key={selectedOccurrence.occurrenceKey}
              occurrence={selectedOccurrence}
              onClose={() => setSelectedKey(null)}
              onEdit={handlePanelEdit}
              onDelete={handlePanelDelete}
            />
          )}
        </div>
      </div>

      {modal && (
        <EventModal
          state={modal}
          onClose={() => setModal(null)}
          onCreate={handleCreate}
          onUpdateAll={handleUpdateAll}
          onUpdateOccurrence={handleUpdateOccurrence}
          onDeleteAll={handleDeleteAll}
          onDeleteOccurrence={handleDeleteOccurrence}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          initial={settings}
          isDark={isDark}
          onCancel={() => setSettingsOpen(false)}
          onSave={handleSaveSettings}
          onDataImported={handleDataImported}
        />
      )}
    </div>
  );
}

export default App;
