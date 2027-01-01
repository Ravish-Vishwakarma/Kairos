import { useCallback, useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { CompactWidget } from "./components/CompactWidget";
import {
  addDays,
  dateKey,
  parseLocal,
  toLocalIso,
  type Occurrence,
} from "./lib/schedule";
import "./App.css";

function applyStoredTheme() {
  const saved = localStorage.getItem("theme");
  const dark = saved ? saved === "dark" : true;
  document.documentElement.classList.toggle("dark", dark);
}

function PinnedApp() {
  const [now, setNow] = useState(() => new Date());
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  const refresh = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  useEffect(() => {
    applyStoredTheme();
    const onStorage = (event: StorageEvent) => {
      if (event.key === "theme") applyStoredTheme();
    };
    window.addEventListener("storage", onStorage);

    let unlisten: Promise<() => void> | null = null;
    if (isTauri()) {
      try {
        unlisten = listen<{ dark: boolean }>("theme-changed", (event) => {
          if (typeof event.payload?.dark === "boolean") {
            document.documentElement.classList.toggle("dark", event.payload.dark);
          }
        });
        void unlisten.catch((error) => {
          console.error("Failed to listen for theme changes", error);
        });
      } catch (error) {
        console.error("Failed to listen for theme changes", error);
      }
    }

    return () => {
      window.removeEventListener("storage", onStorage);
      if (unlisten) {
        void unlisten
          .then((fn) => fn())
          .catch(() => {
            // Listener never registered (e.g. outside Tauri).
          });
      }
    };
  }, []);

  useEffect(() => {
    let unlisten: Promise<() => void> | null = null;
    if (isTauri()) {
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

  useEffect(() => {
    let unlisten: Promise<() => void> | null = null;
    if (isTauri()) {
      try {
        unlisten = listen("calendar-changed", () => refresh());
        void unlisten.catch((error) => {
          console.error("Failed to listen for calendar changes", error);
        });
      } catch (error) {
        console.error("Failed to listen for calendar changes", error);
      }
    }

    const onFocus = () => refresh();
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      if (unlisten) {
        void unlisten
          .then((fn) => fn())
          .catch(() => {
            // Listener never registered (e.g. outside Tauri).
          });
      }
    };
  }, [refresh]);

  const todayKey = dateKey(now);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    const start = parseLocal(`${todayKey}T00:00:00`);
    (async () => {
      try {
        const data = await invoke<Occurrence[]>("get_occurrences", {
          rangeStart: toLocalIso(start),
          rangeEnd: toLocalIso(addDays(start, 7)),
        });
        if (!cancelled) setOccurrences(data);
      } catch (error) {
        console.error("Failed to load pinned events", error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [todayKey, refreshTick]);

  async function handleUnpin() {
    if (!isTauri()) return;
    try {
      await invoke("hide_pinned_widget");
    } catch (error) {
      console.error("Failed to hide pinned widget", error);
    }
  }

  return (
    <div className="h-dvh w-full overflow-hidden bg-transparent">
      <CompactWidget
        occurrences={occurrences}
        now={now}
        onUnpin={handleUnpin}
      />
    </div>
  );
}

export default PinnedApp;
