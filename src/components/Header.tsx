import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  Square,
  X,
} from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  addDays,
  formatLongDate,
  formatMonthYear,
  formatWeekRange,
  startOfWeek,
} from "@/lib/schedule";

export type ViewMode = "month" | "week" | "day" | "schedule";

const VIEW_OPTIONS: { value: ViewMode; label: string }[] = [
  { value: "month", label: "Month" },
  { value: "week", label: "Week" },
  { value: "day", label: "Day" },
  { value: "schedule", label: "Schedule" },
];

interface HeaderProps {
  view: ViewMode;
  anchorDate: Date;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onViewChange: (view: ViewMode) => void;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
}

function formatTitle(view: ViewMode, anchorDate: Date): string {
  switch (view) {
    case "month":
      return formatMonthYear(anchorDate);
    case "week": {
      const start = startOfWeek(anchorDate, 0);
      return formatWeekRange(start, addDays(start, 7));
    }
    case "day":
      return formatLongDate(anchorDate);
    case "schedule":
      return "Schedule";
  }
}

export function Header({
  view,
  anchorDate,
  sidebarCollapsed,
  onToggleSidebar,
  onViewChange,
  onPrev,
  onNext,
  onToday,
}: HeaderProps) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauri()) return;
    const win = getCurrentWindow();
    let active = true;
    let unlisten: (() => void) | undefined;
    win
      .isMaximized()
      .then((value) => {
        if (active) setMaximized(value);
      })
      .catch(() => {});
    win
      .onResized(() => {
        win
          .isMaximized()
          .then((value) => {
            if (active) setMaximized(value);
          })
          .catch(() => {});
      })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  async function handleMinimize() {
    try {
      await getCurrentWindow().minimize();
    } catch (error) {
      console.error("Failed to minimize window", error);
    }
  }

  async function handleToggleMaximize() {
    const win = getCurrentWindow();
    try {
      await win.toggleMaximize();
      setMaximized(await win.isMaximized());
    } catch (error) {
      console.error("Failed to maximize window", error);
    }
  }

  async function handleClose() {
    try {
      await getCurrentWindow().close();
    } catch (error) {
      console.error("Failed to close window", error);
    }
  }

  return (
    <header
      data-tauri-drag-region="deep"
      className="flex h-12 shrink-0 select-none items-center gap-2 border-b border-border/60 bg-background/80 pl-3 pr-2"
    >
      <div className="flex items-center gap-1" data-tauri-drag-region="false">
        <button
          type="button"
          onClick={onToggleSidebar}
          title={sidebarCollapsed ? "Show sidebar" : "Hide sidebar"}
          aria-label={sidebarCollapsed ? "Show sidebar" : "Hide sidebar"}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="size-4" />
          ) : (
            <PanelLeftClose className="size-4" />
          )}
        </button>
        <button
          type="button"
          onClick={onToday}
          title="Go to today"
          className="h-7 rounded-md border border-border bg-background px-2.5 text-[11px] font-medium transition-colors hover:bg-muted dark:bg-input/30"
        >
          Today
        </button>
        <button
          type="button"
          onClick={onPrev}
          title="Previous"
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          <ChevronLeft className="size-4" />
        </button>
        <button
          type="button"
          onClick={onNext}
          title="Next"
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>

      <h1 className="ml-1 min-w-0 truncate text-[17px] font-semibold tracking-tight">
        {formatTitle(view, anchorDate)}
      </h1>

      <div className="h-full min-w-2 flex-1" />

      <div
        className="flex items-center gap-0.5 rounded-lg border border-border/60 bg-muted/40 p-0.5"
        data-tauri-drag-region="false"
      >
        {VIEW_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onViewChange(option.value)}
            className={`h-6 rounded-md px-2 text-[11px] font-medium transition-colors ${
              view === option.value
                ? "bg-blue-500 text-white shadow-sm"
                : "text-muted-foreground hover:bg-background/80 hover:text-foreground"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div
        className="ml-1 flex items-center gap-0.5 border-l border-border/60 pl-1.5"
        data-tauri-drag-region="false"
      >
        <button
          type="button"
          onClick={handleMinimize}
          title="Minimize"
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Minus className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={handleToggleMaximize}
          title={maximized ? "Restore" : "Maximize"}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {maximized ? (
            <Copy className="size-3" />
          ) : (
            <Square className="size-3" />
          )}
        </button>
        <button
          type="button"
          onClick={handleClose}
          title="Close to tray"
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-red-500 hover:text-white"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </header>
  );
}
