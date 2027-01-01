import { CalendarDays, Moon, Pin, Plus, Settings, Sun } from "lucide-react";
import { MiniCalendar } from "./MiniCalendar";
import type { Occurrence } from "@/lib/schedule";

interface SidebarProps {
  miniMonth: Date;
  anchorDate: Date;
  today: Date;
  occurrences: Occurrence[];
  onMiniMonthChange: (delta: number) => void;
  onSelectDate: (date: Date) => void;
  onCreateClick: () => void;
  onOpenSettings: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onPin: () => void;
}

export function Sidebar({
  miniMonth,
  anchorDate,
  today,
  occurrences,
  onMiniMonthChange,
  onSelectDate,
  onCreateClick,
  onOpenSettings,
  isDark,
  onToggleTheme,
  onPin,
}: SidebarProps) {
  return (
    <aside className="flex w-[216px] shrink-0 flex-col gap-3 border-r border-border/60 bg-neutral-100/70 px-3 py-3 dark:bg-neutral-900/60">
      <div
        data-tauri-drag-region="deep"
        className="flex items-center gap-2 px-1"
      >
        <span className="flex size-6 items-center justify-center rounded-md bg-blue-500 text-white">
          <CalendarDays className="size-3.5" />
        </span>
        <span className="text-sm font-semibold tracking-tight">Kairos</span>
      </div>

      <button
        type="button"
        data-tauri-drag-region="false"
        onClick={onCreateClick}
        className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-blue-500 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-blue-400"
      >
        <Plus className="size-4" />
        Create
      </button>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <MiniCalendar
          month={miniMonth}
          anchorDate={anchorDate}
          today={today}
          occurrences={occurrences}
          onMonthChange={onMiniMonthChange}
          onSelectDate={onSelectDate}
        />
      </div>

      <div className="flex flex-col gap-0.5 border-t border-border/60 pt-2">
        <button
          type="button"
          data-tauri-drag-region="false"
          onClick={onPin}
          title="Open the pinned always-on-top widget"
          className="flex h-7 items-center gap-2 rounded-md px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          <Pin className="size-3.5" />
          Pinned widget
        </button>
        <button
          type="button"
          data-tauri-drag-region="false"
          onClick={onToggleTheme}
          className="flex h-7 items-center gap-2 rounded-md px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          {isDark ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
          {isDark ? "Light mode" : "Dark mode"}
        </button>
        <button
          type="button"
          data-tauri-drag-region="false"
          onClick={onOpenSettings}
          className="flex h-7 items-center gap-2 rounded-md px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          <Settings className="size-3.5" />
          Settings
        </button>
      </div>
    </aside>
  );
}
