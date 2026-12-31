import { useEffect, useRef, useState } from "react";
import { Bell, RotateCcw } from "lucide-react";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";

export interface AppSettings {
  title: string;
  body: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  title: "It's time!",
  body: 'It\'s time to do "{task}"',
};

interface SettingsModalProps {
  initial: AppSettings;
  onCancel: () => void;
  onSave: (title: string, body: string) => Promise<void>;
}

export function SettingsModal({
  initial,
  onCancel,
  onSave,
}: SettingsModalProps) {
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [saving, setSaving] = useState(false);
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [autostartError, setAutostartError] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
    titleRef.current?.select();
  }, []);

  useEffect(() => {
    let active = true;
    isEnabled()
      .then((enabled) => {
        if (active) setAutostart(enabled);
      })
      .catch((error) => {
        console.error("Failed to read autostart setting", error);
        if (active) {
          setAutostart(false);
          setAutostartError("Could not read the startup setting");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const canSave =
    title.trim().length > 0 && body.trim().length > 0 && !saving;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    try {
      await onSave(title.trim(), body.trim());
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleAutostart() {
    if (autostart === null || autostartBusy) return;
    const next = !autostart;
    setAutostartBusy(true);
    setAutostartError(null);
    try {
      if (next) {
        await enable();
      } else {
        await disable();
      }
      setAutostart(next);
    } catch (error) {
      console.error("Failed to update autostart setting", error);
      setAutostartError("Failed to update the startup setting");
    } finally {
      setAutostartBusy(false);
    }
  }

  const previewTitle = (title.trim() || DEFAULT_SETTINGS.title).replace(
    /\{task\}/g,
    "Deep Work",
  );
  const previewBody =
    (body.trim() || DEFAULT_SETTINGS.body).replace(/\{task\}/g, "Deep Work");

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/45 p-3 backdrop-blur-[1px]"
      data-tauri-drag-region="false"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <form
        onSubmit={handleSubmit}
        data-tauri-drag-region="false"
        className="w-full max-w-[264px] space-y-2.5 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-2xl"
      >
        <div className="flex items-center gap-1.5">
          <Bell className="size-3.5 text-muted-foreground" />
          <h2 className="text-xs font-semibold">Settings</h2>
          <span className="ml-auto text-[10px] text-muted-foreground">
            Reminder text
          </span>
        </div>

        <label className="flex flex-col gap-0.5">
          <span className="text-[9px] font-medium text-muted-foreground">
            Notification title
          </span>
          <input
            ref={titleRef}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="It's time for {task}"
            maxLength={80}
            className="h-7 w-full rounded-md border border-input bg-background/60 px-2 text-[11px] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30"
          />
        </label>

        <label className="flex flex-col gap-0.5">
          <span className="text-[9px] font-medium text-muted-foreground">
            Notification message
          </span>
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder='It&apos;s time to do "{task}"'
            maxLength={240}
            rows={3}
            className="w-full resize-none rounded-md border border-input bg-background/60 px-2 py-1.5 text-[11px] leading-snug outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30"
          />
        </label>

        <p className="text-[9px] leading-snug text-muted-foreground">
          Use <code className="rounded bg-muted px-1">{"{task}"}</code> in
          either field to insert the task name (or all overlapping tasks).
          Example title: “Time for {"{task}"}”.
        </p>

        <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/50 px-2 py-1.5 dark:bg-input/20">
          <div className="min-w-0">
            <span className="block text-[10px] font-medium leading-tight">
              Start automatically at startup
            </span>
            <span className="mt-0.5 block text-[8.5px] leading-snug text-muted-foreground">
              Launch Kairos when you sign in
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autostart === true}
            aria-label="Start automatically at startup"
            onClick={handleToggleAutostart}
            disabled={autostart === null || autostartBusy}
            className={`relative h-4 w-7 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
              autostart
                ? "bg-blue-500"
                : "bg-neutral-400/50 dark:bg-neutral-600/70"
            }`}
          >
            <span
              className={`absolute top-0.5 size-3 rounded-full bg-white shadow-sm transition-transform ${
                autostart ? "translate-x-3" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>
        {autostartError && (
          <p className="text-[9px] leading-snug text-destructive">
            {autostartError}
          </p>
        )}

        <div className="space-y-1 rounded-lg border border-border/70 bg-background/50 p-2 dark:bg-input/20">
          <span className="block text-[8px] uppercase tracking-wider text-muted-foreground">
            Preview (with task “Deep Work”)
          </span>
          <span className="block truncate text-[10.5px] font-semibold">
            {previewTitle}
          </span>
          <span className="block break-words text-[10px] leading-snug text-muted-foreground">
            {previewBody}
          </span>
        </div>

        <div className="flex items-center gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => {
              setTitle(DEFAULT_SETTINGS.title);
              setBody(DEFAULT_SETTINGS.body);
            }}
            disabled={saving}
            className="flex h-7 items-center gap-1 rounded-md px-1.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <RotateCcw className="size-3" />
            Reset
          </button>
          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="h-7 rounded-md border border-border bg-background px-2.5 text-[11px] font-medium transition-colors hover:bg-muted disabled:opacity-50 dark:bg-input/30"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSave}
              className="h-7 rounded-md bg-primary px-3 text-[11px] font-semibold text-primary-foreground transition-colors hover:bg-primary/80 disabled:opacity-50"
            >
              Save
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
