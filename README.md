<div align="center">

  <img src="resources/kairos.png" alt="Kairos Logo" width="160">

  # Kairos

  **A fast, offline desktop calendar for Windows, macOS and Linux.**

  Month, week, day and schedule views, recurring events, reminders and ICS import/export — all stored locally in SQLite.

  [![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri)](https://v2.tauri.app)
  [![React](https://img.shields.io/badge/React-19-61DAFB?logo=react)](https://react.dev)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript)](https://www.typescriptlang.org)
  [![Rust](https://img.shields.io/badge/Rust-2021-dea584?logo=rust)](https://www.rust-lang.org)
  [![SQLite](https://img.shields.io/badge/SQLite-rusqlite-003B57?logo=sqlite)](https://www.sqlite.org)
  [![License](https://img.shields.io/badge/License-MIT-blue)](LICENSE)

</div>

## Screenshots

**Main calendar — week view**

![Kairos calendar UI](resources/main_ui.png)

**Pinned widget**

<img src="resources/pinned_ui.png" alt="Kairos pinned widget window" width="340" />

## Features

- **Four calendar views** — Month grid, Week timeline, Day timeline and Schedule agenda list.
- **Event details** — title, description, location, all-day toggle, start/end date and time picked with shadcn calendar and time-picker popovers, and a 15-color palette.
- **Recurring events** — daily, weekly, monthly and yearly rules with intervals, weekday selection, end conditions (never / until / count) and per-occurrence exceptions (edit or cancel a single occurrence).
- **Reminders** — native notifications with configurable lead time and notification templates (`{task}`, `{description}`, `{location}`).
- **Offline-first storage** — events, recurrence exceptions, settings and theme live in a local SQLite database. No accounts, no profiles, no cloud sync.
- **ICS import & export** — standard `.ics` calendar files including RRULE, EXDATE, RECURRENCE-ID overrides, VALARM reminders and colors.
- **Full backup & restore** — export/import a versioned JSON backup containing every event, override, setting and the theme.
- **Dark & light themes**, custom frameless window controls, collapsible sidebar, system tray, optional autostart with a shadcn switch.
- **shadcn/ui components** — calendar date picker, date picker popovers, custom time picker, switch and other UI primitives built on Radix UI and Tailwind CSS.
- **Close to tray** — closing the calendar window (via the X button, Alt+F4 or the OS close button) hides it and keeps Kairos running in the system tray. Use the tray menu or left-click the tray icon to bring the window back, and **Quit** to exit completely.
- **Pinned widget** — open a separate tiny always-on-top window showing the active or next event with a progress bar. Show or hide it from the sidebar or the system tray menu.

## How It Works

1. **Create** — click **+ Create** (or click an empty day slot) and fill in the event details in the modal.
2. **Browse** — switch between Month, Week, Day and Schedule views from the header. Use **Today**, arrows or the mini-month to navigate. Collapse the left sidebar with the toggle button at the start of the header; the choice is remembered between launches.
3. **Select** — click any event to open the detail panel on the right, then edit or delete either the single occurrence or the entire series.
4. **Reschedule** — drag events in the week/day grid to move them, or drag their bottom edge to resize. Recurring occurrences are saved as per-occurrence overrides.
5. **Get reminded** — the background Rust timer checks events every second and fires native notifications at each event's reminder time.
6. **Move your data** — Settings → Import & Export handles `.ics` files and full JSON backups.
7. **Pin** — click **Pinned widget** to open a separate slim always-on-top bar (positioned in the corner of the screen). Drag it anywhere, hide it with its unpin button, or toggle it from the system tray menu. The main calendar stays open.
8. **Quit** — closing the calendar window hides it to the tray. Right-click the tray icon and choose **Quit** to exit the app completely.

## Architecture

```mermaid
flowchart TB
    subgraph Frontend["Frontend (React + TypeScript + Tailwind)"]
        UI[Calendar UI<br/>Month / Week / Day / Schedule]
        MODALS[Event modal · Detail panel<br/>Settings modal]
        WIDGET[Pinned widget window]
    end

    subgraph Backend["Backend (Rust + Tauri)"]
        CMD[Tauri commands<br/>CRUD · occurrences · settings · ICS · backup]
        REC[RRULE engine<br/>recurrence.rs]
        TIMER[1-second timer thread<br/>clock ticks + reminders]
        TRAY[System tray]
    end

    subgraph Storage["Storage"]
        DB[(SQLite calendar.db<br/>events · overrides · settings)]
    end

    UI -->|invoke| CMD
    CMD --> REC
    CMD --> DB
    TIMER -->|expand events| REC
    TIMER --> DB
    TIMER -->|clock-tick + notifications| UI
    TRAY -->|show / hide / quit| UI
    UI --> MODALS
    UI --> WIDGET
```

### Tech Stack

| Layer | Technology |
|-------|------------|
| **Desktop Framework** | [Tauri v2](https://v2.tauri.app) |
| **Frontend** | React 19 + TypeScript |
| **Styling** | Tailwind CSS v4 |
| **UI Components** | [shadcn/ui](https://ui.shadcn.com) + [Radix UI](https://www.radix-ui.com) |
| **Date & Time Pickers** | `react-day-picker`, `date-fns`, shadcn Calendar & TimePicker |
| **Backend** | Rust (2021 edition) |
| **Database** | SQLite via `rusqlite` |
| **Build Tooling** | Vite 7 |
| **Icons** | Lucide React + custom Kairos logo |
| **Fonts** | Geist Variable |
| **Notifications** | `tauri-plugin-notification` |
| **File dialogs** | `tauri-plugin-dialog` |

### Key Tauri Commands

| Command | Purpose |
|---------|---------|
| `get_events` / `get_event` | Read stored event definitions |
| `create_event` / `update_event` / `delete_event` | Manage master events |
| `update_occurrence` / `delete_occurrence` | Create, edit or cancel a single occurrence of a recurring event |
| `get_occurrences` | Expand events (including RRULE, EXDATE and overrides) into a date range |
| `get_settings` / `save_settings` | Notification templates and autostart preference |
| `show_pinned_widget` / `hide_pinned_widget` / `toggle_pinned_widget` | Show, hide or toggle the separate pinned widget window |
| `export_ics` / `import_ics` | Export/import `.ics` calendars |
| `export_backup` / `import_backup` | Export/import a complete JSON backup |

---

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org) (LTS recommended)
- [Rust](https://rustup.rs) (stable toolchain)
- [Tauri CLI prerequisites](https://v2.tauri.app/start/prerequisites) for your platform

### Development

```bash
# Install frontend dependencies
npm install

# Run in development (HMR + Tauri window)
npm run tauri dev
```

### Production Build

```bash
# Build a release bundle for your platform
npm run tauri build
```

The compiled installer/app will be placed in `src-tauri/target/release/`.

### Tests

```bash
# Rust unit tests for recurrence expansion, ICS parsing/export and input validation
cd src-tauri
cargo test
```

---

## Project Structure

```
Kairos/
├── src/                        # Frontend
│   ├── App.tsx                 # App shell, state, view range fetching, CRUD handlers
│   ├── PinnedApp.tsx           # Entry for the separate pinned widget window
│   ├── App.css                 # Tailwind v4 theme tokens, scrollbars
│   ├── main.tsx                # React entry point
│   ├── lib/
│   │   ├── schedule.ts         # Types, date helpers, occurrence layout & formatting
│   │   └── recurrence.ts       # RRULE form builder/parser/describer
│   └── components/
│       ├── Header.tsx          # Title, navigation, view switcher, window controls
│       ├── Sidebar.tsx         # Brand, Create button, mini-month, pinned/theme/settings
│       ├── MiniCalendar.tsx    # Miniature month picker with event dots
│       ├── MonthView.tsx       # Month grid
│       ├── TimeGridView.tsx    # Week/day timeline with drag/resize
│       ├── ScheduleView.tsx    # Agenda list
│       ├── EventDetailPanel.tsx# Selected event panel with edit/delete scopes
│       ├── EventModal.tsx      # Create/edit event form with recurrence builder
│       ├── SettingsModal.tsx   # Reminders, autostart, ICS/backup import & export
│       ├── CompactWidget.tsx   # Pinned always-on-top window UI (rendered by PinnedApp.tsx)
│       └── ui/                 # shadcn/ui primitives
│           ├── calendar.tsx    # shadcn Calendar (react-day-picker)
│           ├── date-picker.tsx # Calendar popover date picker
│           ├── time-picker.tsx # Hour / minute / AM-PM time picker
│           ├── popover.tsx     # Radix popover wrapper
│           ├── switch.tsx      # Radix switch (settings toggle)
│           ├── button.tsx
│           ├── input.tsx
│           ├── label.tsx
│           └── select.tsx
├── src-tauri/                  # Backend
│   ├── src/
│   │   ├── main.rs             # Rust entry point
│   │   ├── lib.rs              # Tauri setup, tray, command registration
│   │   ├── db.rs               # SQLite schema, migrations, CRUD, settings, backups
│   │   ├── recurrence.rs       # RRULE expansion, overrides, get_occurrences
│   │   ├── ics.rs              # ICS import/export
│   │   └── timer.rs            # Clock tick emitter + reminder notifications
│   ├── tauri.conf.json         # Window / bundle / build config
│   └── capabilities/           # Security permissions
├── public/
│   └── kairos.png              # App favicon & sidebar logo
├── resources/                  # Logo & README screenshots
│   ├── kairos.png
│   ├── main_ui.png
│   └── pinned_ui.png
└── package.json
```

---

## License

Distributed under the MIT License. See [LICENSE](LICENSE) for more information.
