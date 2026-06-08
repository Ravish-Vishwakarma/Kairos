import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { PhysicalSize } from "@tauri-apps/api/dpi";
import { Footer } from "./components/footer";
import { PinOff } from "lucide-react";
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
      await win.setSize(new PhysicalSize(200, 270));
      await win.setMinSize(new PhysicalSize(200, 270));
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

  const ringRadius = 72;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringProgress = (activeProgress || 0) * ringCirc;
  const activeElapsed = activeClock?.elapsed ?? 0;
  const activeTotal = activeClock?.time ?? 0;

  return isCompact ? (
    <div data-tauri-drag-region className="flex flex-col h-dvh p-3 gap-1.5 bg-neutral-100/50 dark:bg-neutral-900/50 rounded-lg">
      <div className="flex flex-col items-center gap-2 flex-1">
        <svg className="w-44 h-44" viewBox="0 0 160 160">
          <circle
            cx="80" cy="80" r={ringRadius}
            fill="none" stroke="var(--border)" strokeWidth="6"
          />
          <circle
            cx="80" cy="80" r={ringRadius}
            fill="none"
            stroke={activeTodoId ? getColor(activeTodoId) : "var(--foreground)"}
            strokeWidth="6"
            strokeDasharray={`${ringProgress} ${ringCirc - ringProgress}`}
            strokeLinecap="round"
            transform="rotate(-90 80 80)"
            className="transition-all duration-1000"
          />
          <text
            x="80" y="72" textAnchor="middle"
            className="fill-foreground"
            style={{ fontSize: 18, fontWeight: 700, fontFamily: "var(--font-sans)" }}
          >
            {fmtTime(activeElapsed)}
          </text>
          <text
            x="80" y="92" textAnchor="middle"
            className="fill-muted-foreground"
            style={{ fontSize: 11, fontFamily: "var(--font-sans)" }}
          >
            {activeTodoId ? `/ ${fmtTime(activeTotal)}` : "No active task"}
          </text>
        </svg>
        {activeClock ? (
          <p className="text-xs text-muted-foreground text-center truncate max-w-[180px]">
            {activeClock.name}
          </p>
        ) : null}
      </div>
      <div className="space-y-0.5">
        <div className="flex justify-between items-center text-[10px] text-muted-foreground">
          <span>Total Progress</span>
          <button
            onClick={toggleCompact}
            className="size-5 flex items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
          >
            <PinOff className="size-3 text-muted-foreground" />
          </button>
        </div>
        <div className="w-full h-3 bg-muted rounded-sm overflow-hidden flex">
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
      </div>
    </div>
  ) : (
    <>
      <div className="flex flex-col h-dvh p-1.5 gap-0.5 rounded-lg bg-neutral-100/85 dark:bg-neutral-900/85">
        <div className="space-y-0.5 px-0.5">
          <div className="flex justify-between text-[10px] text-muted-foreground">
            <span>Total Progress</span>
            <span className="tabular-nums">{Math.round(globalProgress * 100)}%</span>
          </div>
          <div className="flex justify-between text-[10px] text-muted-foreground/70">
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

        <div className="flex-1 overflow-y-auto min-h-0">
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
