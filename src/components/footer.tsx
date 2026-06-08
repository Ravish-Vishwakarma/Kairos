import { Plus, Play, Pause, RotateCcw, X, Sun, Moon, Pin, PinOff, Monitor } from "lucide-react"
import { Button } from "./ui/button"
import { useState } from "react"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { invoke } from "@tauri-apps/api/core"

function Add_Todo_Area({ onTodoAdded }: { onTodoAdded: () => void }) {
    const [hours, setHours] = useState(0)
    const [minutes, setMinutes] = useState(0)
    const [seconds, setSeconds] = useState(0)
    const [name, setName] = useState("")

    async function handleAdd() {
        if (!name.trim()) return
        const total_sec = hours * 3600 + minutes * 60 + seconds
        if (total_sec <= 0) return
        await invoke("create_clock", { name: name.trim(), time: total_sec })
        setHours(0)
        setMinutes(0)
        setSeconds(0)
        setName("")
        onTodoAdded()
    }

    return (
        <div className="flex flex-col gap-1">
            <div className="flex gap-1">
                <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Todo name"
                    className="h-7 text-xs"
                    onKeyDown={(e) => e.key === "Enter" && handleAdd()}
                />
                <Button onClick={handleAdd} size="sm" className="h-7 text-xs px-2">
                    Add
                </Button>
            </div>
            <div className="flex gap-1.5 items-center">
                <Label className="text-[10px] text-muted-foreground">H:</Label>
                <Input
                    type="number"
                    min={0}
                    placeholder="0"
                    value={hours}
                    onChange={(e) => setHours(Math.max(0, Number(e.target.value)))}
                    className="h-6 w-11 text-[10px]"
                />
                <Label className="text-[10px] text-muted-foreground">M:</Label>
                <Input
                    type="number"
                    min={0}
                    max={59}
                    placeholder="0"
                    value={minutes}
                    onChange={(e) => setMinutes(Math.max(0, Math.min(59, Number(e.target.value))))}
                    className="h-6 w-11 text-[10px]"
                />
                <Label className="text-[10px] text-muted-foreground">S:</Label>
                <Input
                    type="number"
                    min={0}
                    max={59}
                    placeholder="0"
                    value={seconds}
                    onChange={(e) => setSeconds(Math.max(0, Math.min(59, Number(e.target.value))))}
                    className="h-6 w-11 text-[10px]"
                />
            </div>
        </div>
    )
}

function Footer({
    isRunning,
    activeTodoId,
    isDark,
    isCompact,
    onPlayPause,
    onReset,
    onTodoAdded,
    onToggleTheme,
    onToggleCompact,
}: {
    isRunning: boolean
    activeTodoId: number | null
    isDark: boolean
    isCompact: boolean
    onPlayPause: () => void
    onReset: () => void
    onTodoAdded: () => void
    onToggleTheme: () => void
    onToggleCompact: () => void
}) {
    const [isAdding, setIsAdding] = useState(false)
    const [isPinned, setIsPinned] = useState(false)

    async function toggleDesktopPin() {
        if (isPinned) {
            await invoke("unpin_from_desktop")
        } else {
            await invoke("pin_to_desktop")
        }
        setIsPinned(!isPinned)
    }

    return (
        <div className="space-y-1 pt-1 border-t border-border/50">
            <div className="flex gap-1">
                <Button
                    onClick={onPlayPause}
                    size={"icon"}
                    variant={isRunning ? "outline" : "default"}
                    disabled={!activeTodoId && !isRunning}
                    className="size-7"
                >
                    {isRunning ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                </Button>
                <Button
                    onClick={onReset}
                    size={"icon"}
                    variant={"outline"}
                    className="size-7"
                >
                    <RotateCcw className="size-3.5" />
                </Button>
                <div
                    data-tauri-drag-region
                    className="flex-1 h-8 bg-transparent"
                />
                <Button
                    onClick={onToggleTheme}
                    size={"icon"}
                    variant={"outline"}
                    className="size-7"
                >
                    {isDark ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
                </Button>
                <Button
                    onClick={onToggleCompact}
                    size={"icon"}
                    variant={isCompact ? "default" : "outline"}
                    className="size-7"
                >
                    {isCompact ? <Pin className="size-3.5" /> : <PinOff className="size-3.5" />}
                </Button>
                <Button
                    onClick={toggleDesktopPin}
                    size={"icon"}
                    variant={isPinned ? "default" : "outline"}
                    className="size-7"
                >
                    <Monitor className="size-3.5" />
                </Button>
                <Button
                    onClick={() => setIsAdding(!isAdding)}
                    size={"icon"}
                    variant={"outline"}
                    className="size-7"
                >
                    {isAdding ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
                </Button>
            </div>
            {isAdding ? <Add_Todo_Area onTodoAdded={onTodoAdded} /> : null}
        </div>

    )
}

export { Footer }
