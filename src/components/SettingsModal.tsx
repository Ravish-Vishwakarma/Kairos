import { useEffect, useRef, useState } from "react";
import {
  Bell,
  Database,
  Download,
  FileText,
  RotateCcw,
  Upload,
  X,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { open, save } from "@tauri-apps/plugin-dialog";

export interface AppSettings {
  title: string;
  body: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  title: "It's time!",
  body: 'It\'s time to do "{task}"',
};

interface ImportIcsResult {
  eventsImported: number;
  overridesImported: number;
  skipped: number;
}

interface ImportBackupResult {
  eventsImported: number;
  overridesImported: number;
  settingsImported: number;
  theme: string | null;
}

interface SettingsModalProps {
  initial: AppSettings;
  isDark: boolean;
  onCancel: () => void;
  onSave: (title: string, body: string) => Promise<void>;
  onDataImported: (theme: string | null) => Promise<AppSettings | null>;
}

function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

function dateStamp(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate(),
  ).padStart(2, "0")}`;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function SettingsModal({
  initial,
  isDark,
  onCancel,
  onSave,
  onDataImported,
}: SettingsModalProps) {
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [autostartError, setAutostartError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [dataMessage, setDataMessage] = useState<{
    text: string;
    tone: "ok" | "error";
  } | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  useEffect(() => {
    let active = true;
    isEnabled()
      .then((enabled) => {
        if (active) setAutostart(enabled);
      })
      .catch((err) => {
        console.error("Failed to read autostart setting", err);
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

  const canSave = title.trim().length > 0 && body.trim().length > 0 && !saving;
  const dataBusy = busyAction !== null;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(title.trim(), body.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
    } catch (err) {
      console.error("Failed to update autostart setting", err);
      setAutostartError("Failed to update the startup setting");
    } finally {
      setAutostartBusy(false);
    }
  }

  async function handleExportIcs() {
    if (dataBusy) return;
    setDataMessage(null);
    try {
      const path = await save({
        title: "Export calendar as ICS",
        defaultPath: `kairos-${dateStamp()}.ics`,
        filters: [{ name: "iCalendar", extensions: ["ics"] }],
      });
      if (!path) return;
      setBusyAction("export-ics");
      const count = await invoke<number>("export_ics", { path });
      setDataMessage({
        text: `Exported ${plural(count, "event")} to ${basename(path)}.`,
        tone: "ok",
      });
    } catch (err) {
      setDataMessage({
        text: err instanceof Error ? err.message : String(err),
        tone: "error",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleImportIcs() {
    if (dataBusy) return;
    setDataMessage(null);
    try {
      const selected = await open({
        title: "Import events from ICS",
        multiple: false,
        directory: false,
        filters: [{ name: "iCalendar", extensions: ["ics"] }],
      });
      const path = Array.isArray(selected) ? selected[0] : selected;
      if (!path) return;
      setBusyAction("import-ics");
      const result = await invoke<ImportIcsResult>("import_ics", { path });
      await onDataImported(null);
      setDataMessage({
        text: `Imported ${plural(result.eventsImported, "event")} and ${plural(
          result.overridesImported,
          "exception",
        )}; skipped ${result.skipped} duplicate${result.skipped === 1 ? "" : "s"}.`,
        tone: "ok",
      });
    } catch (err) {
      setDataMessage({
        text: err instanceof Error ? err.message : String(err),
        tone: "error",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExportBackup() {
    if (dataBusy) return;
    setDataMessage(null);
    try {
      const path = await save({
        title: "Export Kairos backup",
        defaultPath: `kairos-backup-${dateStamp()}.json`,
        filters: [{ name: "Kairos backup", extensions: ["json"] }],
      });
      if (!path) return;
      setBusyAction("export-backup");
      await invoke("export_backup", {
        path,
        theme: isDark ? "dark" : "light",
      });
      setDataMessage({
        text: `Backup saved to ${basename(path)}.`,
        tone: "ok",
      });
    } catch (err) {
      setDataMessage({
        text: err instanceof Error ? err.message : String(err),
        tone: "error",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleImportBackup() {
    if (dataBusy) return;
    setDataMessage(null);
    try {
      const selected = await open({
        title: "Import Kairos backup",
        multiple: false,
        directory: false,
        filters: [{ name: "Kairos backup", extensions: ["json"] }],
      });
      const path = Array.isArray(selected) ? selected[0] : selected;
      if (!path) return;
      const confirmed = window.confirm(
        "Importing a backup replaces all current events, reminders, settings and theme. Continue?",
      );
      if (!confirmed) return;
      setBusyAction("import-backup");
      const result = await invoke<ImportBackupResult>("import_backup", { path });
      const updated = await onDataImported(result.theme);
      if (updated) {
        setTitle(updated.title);
        setBody(updated.body);
      }
      setDataMessage({
        text: `Restored ${plural(result.eventsImported, "event")}, ${plural(
          result.overridesImported,
          "exception",
        )} and ${plural(result.settingsImported, "setting")}.`,
        tone: "ok",
      });
    } catch (err) {
      setDataMessage({
        text: err instanceof Error ? err.message : String(err),
        tone: "error",
      });
    } finally {
      setBusyAction(null);
    }
  }

  const previewTitle = (title.trim() || DEFAULT_SETTINGS.title)
    .replace(/\{task\}/g, "Deep Work")
    .replace(/\{description\}/g, "Focus block")
    .replace(/\{location\}/g, "Home office");
  const previewBody = (body.trim() || DEFAULT_SETTINGS.body)
    .replace(/\{task\}/g, "Deep Work")
    .replace(/\{description\}/g, "Focus block")
    .replace(/\{location\}/g, "Home office");

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      data-tauri-drag-region="false"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <form
        onSubmit={handleSubmit}
        data-tauri-drag-region="false"
        className="flex max-h-[90vh] w-full max-w-[460px] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border/60 px-4 py-2.5">
          <h2 className="text-sm font-semibold">Settings</h2>
          <button
            type="button"
            onClick={onCancel}
            title="Close"
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>

        <div className="calendar-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-3">
          <section className="space-y-2.5">
            <div className="flex items-center gap-1.5">
              <Bell className="size-3.5 text-muted-foreground" />
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Reminder notifications
              </h3>
              <button
                type="button"
                onClick={() => {
                  setTitle(DEFAULT_SETTINGS.title);
                  setBody(DEFAULT_SETTINGS.body);
                }}
                disabled={saving}
                className="ml-auto flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
              >
                <RotateCcw className="size-2.5" />
                Reset
              </button>
            </div>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-medium text-muted-foreground">
                Notification title
              </span>
              <input
                ref={titleRef}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="It's time for {task}"
                maxLength={80}
                className="h-8 w-full rounded-md border border-input bg-background/60 px-2 text-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30"
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-medium text-muted-foreground">
                Notification message
              </span>
              <textarea
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder='It&apos;s time to do "{task}"'
                maxLength={240}
                rows={3}
                className="w-full resize-none rounded-md border border-input bg-background/60 px-2 py-1.5 text-xs leading-snug outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30"
              />
            </label>

            <p className="text-[10px] leading-snug text-muted-foreground">
              Use{" "}
              <code className="rounded bg-muted px-1">{"{task}"}</code>,{" "}
              <code className="rounded bg-muted px-1">{"{description}"}</code>{" "}
              or <code className="rounded bg-muted px-1">{"{location}"}</code>{" "}
              in either field to insert that event&apos;s details when a
              reminder fires.
            </p>

            <div className="space-y-1 rounded-lg border border-border/70 bg-background/50 p-2.5 dark:bg-input/20">
              <span className="block text-[9px] uppercase tracking-wider text-muted-foreground">
                Preview
              </span>
              <span className="block truncate text-[11.5px] font-semibold">
                {previewTitle}
              </span>
              <span className="block whitespace-pre-wrap break-words text-[10.5px] leading-snug text-muted-foreground">
                {previewBody}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/50 px-2.5 py-2 dark:bg-input/20">
              <div className="min-w-0">
                <span className="block text-[11px] font-medium leading-tight">
                  Start automatically at startup
                </span>
                <span className="mt-0.5 block text-[9.5px] leading-snug text-muted-foreground">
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
              <p className="text-[10px] leading-snug text-destructive">
                {autostartError}
              </p>
            )}
          </section>

          <section className="space-y-2.5 border-t border-border/60 pt-3">
            <div className="flex items-center gap-1.5">
              <Database className="size-3.5 text-muted-foreground" />
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Import &amp; export
              </h3>
            </div>

            <div className="rounded-lg border border-border/70 bg-background/50 p-2.5 dark:bg-input/20">
              <div className="mb-2 flex items-center gap-1.5">
                <FileText className="size-3.5 text-muted-foreground" />
                <span className="text-[11px] font-medium">
                  Calendar file (.ics)
                </span>
              </div>
              <p className="mb-2 text-[10px] leading-snug text-muted-foreground">
                Share events, recurring series and reminders with other
                calendar apps. Imported events are added; existing events with
                the same UID are skipped.
              </p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={handleExportIcs}
                  disabled={dataBusy}
                  className="flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border border-border bg-background px-2 text-[11px] font-medium transition-colors hover:bg-muted disabled:opacity-50 dark:bg-input/30"
                >
                  <Download className="size-3" />
                  {busyAction === "export-ics" ? "Exporting…" : "Export ICS"}
                </button>
                <button
                  type="button"
                  onClick={handleImportIcs}
                  disabled={dataBusy}
                  className="flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border border-border bg-background px-2 text-[11px] font-medium transition-colors hover:bg-muted disabled:opacity-50 dark:bg-input/30"
                >
                  <Upload className="size-3" />
                  {busyAction === "import-ics" ? "Importing…" : "Import ICS"}
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-border/70 bg-background/50 p-2.5 dark:bg-input/20">
              <div className="mb-2 flex items-center gap-1.5">
                <Database className="size-3.5 text-muted-foreground" />
                <span className="text-[11px] font-medium">
                  Full backup (.json)
                </span>
              </div>
              <p className="mb-2 text-[10px] leading-snug text-muted-foreground">
                Includes every event, recurring exception, notification setting
                and your theme. Importing a backup replaces all current data.
              </p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  disabled={dataBusy}
                  className="flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border border-border bg-background px-2 text-[11px] font-medium transition-colors hover:bg-muted disabled:opacity-50 dark:bg-input/30"
                >
                  <Download className="size-3" />
                  {busyAction === "export-backup"
                    ? "Exporting…"
                    : "Export backup"}
                </button>
                <button
                  type="button"
                  onClick={handleImportBackup}
                  disabled={dataBusy}
                  className="flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border border-border bg-background px-2 text-[11px] font-medium transition-colors hover:bg-muted disabled:opacity-50 dark:bg-input/30"
                >
                  <Upload className="size-3" />
                  {busyAction === "import-backup"
                    ? "Restoring…"
                    : "Import backup"}
                </button>
              </div>
            </div>

            {dataMessage && (
              <p
                className={`rounded-md px-2 py-1.5 text-[10px] leading-snug ${
                  dataMessage.tone === "error"
                    ? "bg-destructive/10 text-destructive"
                    : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {dataMessage.text}
              </p>
            )}
          </section>

          {error && (
            <p className="text-[10px] leading-snug text-destructive">{error}</p>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-1.5 border-t border-border/60 px-4 py-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="h-8 rounded-md border border-border bg-background px-3 text-[11px] font-medium transition-colors hover:bg-muted disabled:opacity-50 dark:bg-input/30"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSave}
            className="h-8 rounded-md bg-primary px-4 text-[11px] font-semibold text-primary-foreground transition-colors hover:bg-primary/80 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}
