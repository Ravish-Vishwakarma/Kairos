import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { DayView } from "./components/DayView";
import { CompactWidget } from "./components/CompactWidget";
import {
  DEFAULT_SETTINGS,
  type AppSettings,
} from "./components/SettingsModal";
import { nowSeconds, type ScheduleEvent } from "./lib/schedule";
import "./App.css";

function App() {
  const [events, setEvents] = useState<ScheduleEvent[]>([]);
  const [now, setNow] = useState(() => nowSeconds());
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem("theme");
    return saved ? saved === "dark" : true;
  });
  const [isCompact, setIsCompact] = useState(false);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.closest("input, textarea") || target.isContentEditable)) {
        return;
      }
      e.preventDefault();
    };
    document.addEventListener("contextmenu", handler);
    return () => document.removeEventListener("contextmenu", handler);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    localStorage.setItem("theme", isDark ? "dark" : "light");
  }, [isDark]);

  const fetchEvents = useCallback(async () => {
    try {
      const data = await invoke<ScheduleEvent[]>("get_events");
      setEvents(data);
    } catch (error) {
      console.error("Failed to load schedule", error);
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
    void fetchEvents();
    void fetchSettings();

    const unlistenTick = listen<{ now: number }>("clock-tick", (event) => {
      setNow(event.payload.now);
    });

    return () => {
      void unlistenTick.then((fn) => fn());
    };
  }, [fetchEvents, fetchSettings]);

  async function toggleCompact() {
    const next = !isCompact;
    setIsCompact(next);
    const win = getCurrentWindow();
    try {
      await win.setAlwaysOnTop(next);
      await win.setResizable(!next);
      if (next) {
        await win.setSize(new LogicalSize(284, 56));
        await win.setMinSize(new LogicalSize(284, 56));
      } else {
        await win.setSize(new LogicalSize(320, 500));
        await win.setMinSize(new LogicalSize(320, 500));
      }
    } catch (error) {
      console.error("Failed to resize window", error);
    }
  }

  async function handleAdd(
    name: string,
    description: string,
    start: number,
    duration: number,
  ) {
    try {
      await invoke("create_event", { name, description, start, duration });
      await fetchEvents();
    } catch (error) {
      console.error("Failed to create task", error);
    }
  }

  async function handleUpdate(
    id: number,
    name: string,
    description: string,
    start: number,
    duration: number,
  ) {
    const previous = events;
    setEvents((prev) =>
      prev.map((event) =>
        event.id === id
          ? { ...event, name, description, start, duration }
          : event,
      ),
    );
    try {
      await invoke("update_event", {
        id,
        name,
        description,
        start,
        duration,
      });
      await fetchEvents();
    } catch (error) {
      console.error("Failed to update task", error);
      setEvents(previous);
    }
  }

  async function handleDelete(id: number) {
    const previous = events;
    setEvents((prev) => prev.filter((event) => event.id !== id));
    try {
      await invoke("delete_event", { id });
      await fetchEvents();
    } catch (error) {
      console.error("Failed to delete task", error);
      setEvents(previous);
    }
  }

  async function handleSaveSettings(title: string, body: string) {
    try {
      const saved = await invoke<AppSettings>("save_settings", {
        title,
        body,
      });
      setSettings(saved);
    } catch (error) {
      console.error("Failed to save settings", error);
    }
  }

  return isCompact ? (
    <CompactWidget events={events} now={now} onUnpin={toggleCompact} />
  ) : (
    <DayView
      events={events}
      now={now}
      isDark={isDark}
      settings={settings}
      onAdd={handleAdd}
      onUpdate={handleUpdate}
      onDelete={handleDelete}
      onSaveSettings={handleSaveSettings}
      onToggleTheme={() => setIsDark((prev) => !prev)}
      onPin={toggleCompact}
    />
  );
}

export default App;
