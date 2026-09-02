import { RotateCcw, Trash2 } from "lucide-react"
import { Button } from "./ui/button"

interface Clock {
  id: number
  name: string
  time: number
  elapsed: number
}

const COLORS = [
  "#ef4444", "#f97316", "#eab308", "#22c55e", "#06b6d4",
  "#3b82f6", "#8b5cf6", "#ec4899", "#14b8a6", "#f43f5e",
  "#d946ef", "#10b981", "#f59e0b", "#6366f1", "#84cc16",
]

function getColor(id: number): string {
  return COLORS[id % COLORS.length]
}

function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${s}s`
  return `${s}s`
}

function CircularProgress({ progress, active, color }: { progress: number; active: boolean; color: string }) {
  const radius = 11
  const circumference = 2 * Math.PI * radius
  const offset = circumference * (1 - Math.min(Math.max(progress, 0), 1))

  return (
    <div className="relative w-7 h-7 flex items-center justify-center shrink-0">
      <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 26 26">
        <circle
          cx="13" cy="13" r={radius}
          fill="none"
          stroke="currentColor"
          className="text-muted-foreground/20"
          strokeWidth="2.5"
        />
        <circle
          cx="13" cy="13" r={radius}
          fill="none"
          stroke={color}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-1000"
          style={{ opacity: active ? 1 : 0.4 }}
        />
      </svg>
      <span className={`text-[8px] font-medium ${active ? "text-foreground" : "text-muted-foreground"}`}>
        {Math.round(progress * 100)}
      </span>
    </div>
  )
}

function TodoItem({
  clock,
  isActive,
  progress,
  onSelect,
  onDelete,
  onReset,
}: {
  clock: Clock
  isActive: boolean
  progress: number
  onSelect: () => void
  onDelete: () => void
  onReset: () => void
}) {
  const color = getColor(clock.id)

  return (
    <div
      data-tauri-drag-region="false"
      className={`relative flex items-center gap-1.5 p-1.5 rounded-md border cursor-pointer transition-all ${
        isActive
          ? "dark:bg-neutral-800/80 bg-neutral-200/80"
          : "dark:bg-neutral-800/50 bg-neutral-200/50 border-border hover:border-primary/40"
      }`}
      style={{
        borderColor: isActive ? color : undefined,
        borderWidth: isActive ? 1.5 : 1,
        backgroundColor: isActive ? `${color}25` : undefined,
      }}
      onClick={onSelect}
    >
      <CircularProgress progress={progress} active={isActive} color={color} />

      <div className="flex-1 min-w-0">
        <p className="text-xs font-medium truncate leading-tight">{clock.name}</p>
        <p className="text-[10px] text-muted-foreground">
          {formatTime(clock.elapsed)} / {formatTime(clock.time)}
        </p>
      </div>

      <Button
        variant="ghost"
        size="icon"
        className="size-5 text-muted-foreground hover:text-primary shrink-0"
        onClick={(e) => {
          e.stopPropagation()
          onReset()
        }}
      >
        <RotateCcw className="size-3" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="size-5 text-muted-foreground hover:text-destructive shrink-0"
        onClick={(e) => {
          e.stopPropagation()
          onDelete()
        }}
      >
        <Trash2 className="size-3" />
      </Button>
    </div>
  )
}

function TodoBody({
  clocks,
  activeTodoId,
  activeProgress,
  onSelect,
  onDelete,
  onReset,
}: {
  clocks: Clock[]
  activeTodoId: number | null
  activeProgress: number
  onSelect: (id: number) => void
  onDelete: (id: number) => void
  onReset: (id: number) => void
}) {
  if (clocks.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-xs text-muted-foreground">
        <p>No todos yet. Add one below!</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-1 p-0.5">
      {clocks.map((clock) => (
        <TodoItem
          key={clock.id}
          clock={clock}
          isActive={clock.id === activeTodoId}
          progress={
            clock.id === activeTodoId
              ? activeProgress
              : clock.time > 0
                ? clock.elapsed / clock.time
                : 0
          }
          onSelect={() => onSelect(clock.id)}
          onDelete={() => onDelete(clock.id)}
          onReset={() => onReset(clock.id)}
        />
      ))}
    </div>
  )
}

export { TodoBody, getColor }
