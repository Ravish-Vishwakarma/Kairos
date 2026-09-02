import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { PhysicalSize } from "@tauri-apps/api/dpi";
import { Footer } from "./components/footer";
import { PinOff, Play, Pause } from "lucide-react";
import { TodoBody, getColor } from "./components/todo";
import "./App.css";

interface Clock {
  id: number;
  name: string;
  time: number;
  elapsed: number;
}

interface TimerPayload {
  elapsed: number;
  total: number;
  active_todo_id: number | null;
  running: boolean;
}

function App() {
  const [clocks, setClocks] = useState<Clock[]>([]);
  const [activeTodoId, setActiveTodoId] = useState<number | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem("theme");
    return saved ? saved === "dark" : true;
  });
  const [isCompact, setIsCompact] = useState(false);

  useEffect(() => {
    const handler = (e: MouseEvent) => e.preventDefault();
    document.addEventListener("contextmenu", handler);
    return () => document.removeEventListener("contextmenu", handler);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    localStorage.setItem("theme", isDark ? "dark" : "light");
  }, [isDark]);

  async function toggleCompact() {
    const next = !isCompact;
    setIsCompact(next);
    const win = getCurrentWindow();
    await win.setAlwaysOnTop(next);
    if (next) {
      await win.setSize(new PhysicalSize(180, 200));
      await win.setMinSize(new PhysicalSize(180, 200));
    } else {
      await win.setSize(new PhysicalSize(320, 500));
      await win.setMinSize(new PhysicalSize(320, 500));
    }
  }

  const fetchClocks = useCallback(async () => {
    const data = await invoke<Clock[]>("get_clocks");
    setClocks(data);
  }, []);

  useEffect(() => {
    fetchClocks();

    const unlistenTick = listen<TimerPayload>("timer-tick", (event) => {
      setClocks((prev) =>
        prev.map((c) =>
          c.id === event.payload.active_todo_id
            ? { ...c, elapsed: event.payload.elapsed }
            : c,
        ),
      );
    });

    const unlistenComplete = listen<{
      todo_id: number;
      elapsed: number;
      total: number;
    }>("timer-complete", async (event) => {
      setIsRunning(false);
      await invoke("update_elapsed", {
        id: event.payload.todo_id,
        elapsed: event.payload.total,
      });
      await fetchClocks();
    });

    return () => {
      unlistenTick.then((fn) => fn());
      unlistenComplete.then((fn) => fn());
    };
  }, [fetchClocks]);

  const totalTime = clocks.reduce((sum, c) => sum + c.time, 0);
  const totalElapsed = clocks.reduce((sum, c) => sum + c.elapsed, 0);
  const globalProgress =
    totalTime > 0 ? Math.min(totalElapsed / totalTime, 1) : 0;
  const timeRemaining = totalTime - totalElapsed;
  const fmtTime = (s: number) => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  };
  const expectedFinish = new Date(Date.now() + timeRemaining * 1000);
  const fmtExpected = `${String(expectedFinish.getHours()).padStart(2, "0")}:${String(expectedFinish.getMinutes()).padStart(2, "0")}`;

  const activeClock = clocks.find((c) => c.id === activeTodoId);
  const activeProgress =
    activeClock && activeClock.time > 0
      ? Math.min(activeClock.elapsed / activeClock.time, 1)
      : 0;
  const sortedClocks = [...clocks].sort(
    (a, b) => Number(a.elapsed >= a.time) - Number(b.elapsed >= b.time),
  );

  async function handlePause() {
    const elapsed = await invoke<number>("pause_timer");
    setIsRunning(false);
    if (activeTodoId) {
      await invoke("update_elapsed", { id: activeTodoId, elapsed });
    }
    await fetchClocks();
  }

  async function handleSelect(id: number) {
    if (isRunning) {
      await handlePause();
    }
    setActiveTodoId(id);
    setClocks((prev) => prev.map((c) => ({ ...c })));
    await invoke("start_timer", { todoId: id });
    setIsRunning(true);
  }

  async function handleDelete(id: number) {
    if (activeTodoId === id) {
      if (isRunning) {
        await invoke("pause_timer");
        setIsRunning(false);
      }
      setActiveTodoId(null);
    }
    await invoke("delete_clock", { id });
    await fetchClocks();
  }

  async function handleResetTask(id: number) {
    if (activeTodoId === id && isRunning) {
      await invoke("pause_timer");
      setIsRunning(false);
    }
    await invoke("reset_todo", { id });
    setClocks((prev) =>
      prev.map((c) => (c.id === id ? { ...c, elapsed: 0 } : c)),
    );
  }

  async function handleResetAll() {
    if (isRunning) {
      await invoke("pause_timer");
      setIsRunning(false);
    }
    setActiveTodoId(null);
    await invoke("reset_all");
    setClocks((prev) => prev.map((c) => ({ ...c, elapsed: 0 })));
  }

  async function handlePlayPause() {
    if (isRunning) {
      await handlePause();
    } else if (activeTodoId) {
      await invoke("start_timer", { todoId: activeTodoId });
      setClocks((prev) => prev.map((c) => ({ ...c })));
      setIsRunning(true);
    }
  }

  const activeElapsed = activeClock?.elapsed ?? 0;
  const activeTotal = activeClock?.time ?? 0;

  const completedCount = clocks.filter((c) => c.elapsed >= c.time).length;

  return isCompact ? (
    <div data-tauri-drag-region className="flex flex-col h-dvh p-2 gap-1 bg-neutral-100/50 dark:bg-black/80 rounded-lg">
      <div data-tauri-drag-region className="flex flex-col items-center gap-0.5 pt-1">
        <span className="text-xl font-bold tabular-nums text-foreground">
          {activeTodoId ? fmtTime(activeElapsed) : "0:00:00"}
        </span>
        {activeClock ? (
          <>
            <span className="text-[10px] text-muted-foreground tabular-nums">
              / {fmtTime(activeTotal)}
            </span>
            <span className="text-[11px] text-muted-foreground text-center truncate max-w-[180px]">
              {activeClock.name}
            </span>
          </>
        ) : (
          <span className="text-[11px] text-muted-foreground">No active task</span>
        )}
      </div>

      <div data-tauri-drag-region className="flex-1 overflow-y-auto min-h-0 px-0.5 compact-scrollbar">
        {sortedClocks.map((c) => {
          const pct = c.time > 0 ? Math.round((c.elapsed / c.time) * 100) : 0;
          const isActive = c.id === activeTodoId;
          const isDone = c.elapsed >= c.time;
          return (
            <button
              key={c.id}
              data-tauri-drag-region="false"
              onClick={() => handleSelect(c.id)}
              className={`w-full flex items-center gap-1.5 px-1.5 py-[3px] rounded text-left transition-colors cursor-pointer ${
                isActive
                  ? "bg-black/10 dark:bg-white/10"
                  : "hover:bg-black/5 dark:hover:bg-white/5"
              } ${isDone && !isActive ? "opacity-40" : ""}`}
            >
              <span
                className="size-1.5 rounded-full shrink-0"
                style={{ backgroundColor: getColor(c.id) }}
              />
              <span className="text-[11px] truncate flex-1">{c.name}</span>
              <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">
                {pct}%
              </span>
            </button>
          );
        })}
      </div>

      <div data-tauri-drag-region className="space-y-0.5 pt-0.5 border-t border-border/40">
        <div className="flex items-center gap-1">
          <button
            data-tauri-drag-region="false"
            onClick={handlePlayPause}
            disabled={!activeTodoId && !isRunning}
            className="size-6 flex items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
          >
            {isRunning ? (
              <Pause className="size-3.5" />
            ) : (
              <Play className="size-3.5" />
            )}
          </button>
          <div className="flex-1 h-2.5 bg-muted rounded-sm overflow-hidden flex">
            {clocks.map((c) => {
              const pct = totalTime > 0 ? (c.elapsed / totalTime) * 100 : 0;
              if (pct <= 0) return null;
              return (
                <div
                  key={c.id}
                  className="h-full first:rounded-l-sm last:rounded-r-sm"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: getColor(c.id),
                  }}
                />
              );
            })}
          </div>
          <span className="text-[9px] text-muted-foreground tabular-nums shrink-0">
            {completedCount}/{clocks.length}
          </span>
          <button
            data-tauri-drag-region="false"
            onClick={toggleCompact}
            className="size-6 flex items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
          >
            <PinOff className="size-3 text-muted-foreground" />
          </button>
        </div>
      </div>
    </div>
  ) : (
    <>
      <div data-tauri-drag-region className="flex flex-col h-dvh p-1.5 gap-0.5 rounded-lg bg-neutral-100/85 dark:bg-neutral-900/85">
        <div data-tauri-drag-region className="space-y-0.5 px-0.5">
          <div data-tauri-drag-region className="flex justify-between text-[10px] text-muted-foreground">
            <span>Total Progress</span>
            <span className="tabular-nums">{Math.round(globalProgress * 100)}%</span>
          </div>
          <div data-tauri-drag-region className="flex justify-between text-[10px] text-muted-foreground/70">
            <span className="tabular-nums">{fmtTime(timeRemaining)} left</span>
            <span className="tabular-nums">~{fmtExpected}</span>
          </div>
          <div className="w-full h-5 bg-muted rounded-sm overflow-hidden flex">
            {clocks.map((c) => {
              const pct =
                totalTime > 0 ? (c.elapsed / totalTime) * 100 : 0;
              if (pct <= 0) return null;
              return (
                <div
                  key={c.id}
                  className="h-full transition-all duration-1000 first:rounded-l-sm last:rounded-r-sm"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: getColor(c.id),
                  }}
                />
              );
            })}
          </div>
        </div>

        <div data-tauri-drag-region className="flex-1 overflow-y-auto min-h-0">
          <TodoBody
            clocks={sortedClocks}
            activeTodoId={activeTodoId}
            activeProgress={
              isRunning || activeTodoId !== null ? activeProgress : 0
            }
            onSelect={handleSelect}
            onDelete={handleDelete}
            onReset={handleResetTask}
          />
        </div>

        <Footer
          isRunning={isRunning}
          activeTodoId={activeTodoId}
          isDark={isDark}
          isCompact={isCompact}
          onPlayPause={handlePlayPause}
          onReset={handleResetAll}
          onTodoAdded={fetchClocks}
          onToggleTheme={() => setIsDark((p) => !p)}
          onToggleCompact={toggleCompact}
        />
      </div>
    </>
  );
}

export default App;
