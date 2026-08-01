# Focus — Product Spec

## Overview

Focus is a macOS menu bar app that helps you stay accountable to what you're working on. A global shortcut opens a compact overlay showing your current task and sub-steps. From there you can tap a mic button to voice-log what you just did. Entries accumulate into a timestamped log. A separate main window shows the full history. Claude handles transcription cleanup, sub-step suggestions, and end-of-session summaries.

---

## Tech Stack

| Layer | Choice | Why |
|---|---|---|
| Shell | Electron (via Electron Forge + Vite) | Global shortcuts, tray icon, frameless windows, native module support, cross-platform path later |
| UI | React + Tailwind | Fast iteration, component-based |
| Transcription | OpenAI Whisper API | Reliable, no local model needed |
| AI | Claude API (claude-sonnet-4-5) | Transcript cleanup, sub-step suggestions, completion detection, summaries |
| Storage | SQLite (via better-sqlite3) | Local-first, zero setup, fast. Schema designed for easy migration to Supabase later |
| Audio capture | Web Audio API + MediaRecorder | Built into Electron renderer |

### API Keys

All secrets stored in a `.env` file in the project root, loaded via `dotenv` in the main process only. Keys are never exposed to the renderer — all API calls route through IPC to the main process.

```
OPENAI_API_KEY=sk-...
ANTHROPIC_API_KEY=sk-ant-...
```

---

## Design Direction

- **Dark mode** — muted, low-contrast background tones
- **Pastel accents** — soft, desaturated colors for status indicators, active states, and highlights
- **Minimal and sleek** — generous whitespace, subtle borders, no heavy UI chrome
- **Typography:** System UI (San Francisco on Mac), clean weights
- **Time displays and metadata:** Very subtle, secondary color, never visually dominant

---

## Data Model

### `tasks`
```
id          text  PK  (uuid generated in app)
title       text
status      text  'active' | 'completed'
created_at  text  (ISO timestamp)
ended_at    text  (nullable)
```

Note on "active" vs "current": Multiple tasks can have `status=active` (meaning "not finished yet"). The app's state store tracks which single task is the **current** one — the one shown in the overlay. The task rail distinguishes: `●` current, `○` active (not current), `✓` completed.

### `substeps`
```
id            text     PK  (uuid)
task_id       text     FK → tasks
text          text
completed     integer  (0 | 1)
completed_at  text     (ISO timestamp, nullable — set when marked done)
order         integer  (gaps of 1000: 1000, 2000, 3000 — allows reordering without rewriting all rows)
created_at    text     (ISO timestamp)
```

### `log_entries`
```
id           text  PK  (uuid)
task_id      text  FK → tasks
session_id   text  FK → sessions
transcript   text  (raw Whisper output)
cleaned_text text  (Claude-cleaned version, nullable until cleanup completes)
created_at   text  (ISO timestamp)
```

Note: Audio is not persisted. Raw audio buffers are discarded after Whisper transcription completes.

### `sessions`
```
id          text  PK  (uuid)
task_id     text  FK → tasks
started_at  text  (ISO timestamp)
ended_at    text  (nullable — null while session is active)
summary     text  (Claude-generated, nullable)
```

A task can have **multiple sessions** over its lifetime (e.g., work on it Monday, pick it up again Wednesday). The main window aggregates all sessions and log entries for a task when viewing it. Log entries are explicitly linked to their session via `session_id`.

---

## Shortcuts

| Shortcut | Action |
|---|---|
| `⌘⇧Space` | Open task overlay (shows current task, sub-steps, mic button) |
| `⌘⇧⌥Space` | Open new-task overlay |
| `⌘⇧L` | Open / focus main log window |
| `Esc` | Dismiss overlay |

All shortcuts are registered globally via Electron's `globalShortcut` API so they work regardless of focused app.

---

## Surface 1 — The Overlay

A frameless, always-on-top window. Appears on shortcut, dismisses after submission or `Esc`. Draggable. Defaults to upper-left corner on first launch; position persists after user moves it.

### Mode A — Task Overlay (⌘⇧Space)

The primary interaction surface. Shows your current task at a glance and lets you voice-log updates. This is 90% of the app's usage — open, talk, close, back to work.

**Default state (not recording):**
```
┌─────────────────────────────────────────┐
│  ● Filing paperwork for Acme Co          │
│  9:14am · 47 min                        │  ← subtle, muted time
│  ─────────────────────────────────────  │
│  ✓ Register as vendor               │  ← dimmed
│  ✓ Complete terms of service           │  ← dimmed
│  ○ Submit 1065                         │  ← highlighted as next
│  ─────────────────────────────────────  │
│  Last: Reviewed privacy policy draft    │  ← most recent log entry
│  ─────────────────────────────────────  │
│              [ 🎤 Log update ]          │  ← mic button
└─────────────────────────────────────────┘
```

**Recording state (after clicking mic):**
```
┌─────────────────────────────────────────┐
│  ● Filing paperwork for Acme Co          │
│  ─────────────────────────────────────  │
│  ████████░░░░░░░░░░░░░░░░░░░░░░░░░░░░  │  ← live waveform
│  Recording... tap to stop               │
│              [ ⏹ Stop ]                 │
└─────────────────────────────────────────┘
```

**Behavior:**
1. `⌘⇧Space` opens overlay showing current task, sub-steps, last log entry, and mic button
2. User can just glance and hit `Esc` to dismiss (quick-view use case)
3. Or click the mic button to start recording — overlay transitions to recording state
4. Click stop (or press `⌘⇧Space` again) to stop recording
5. Brief "Transcribing..." state (spinner)
6. Cleaned transcript flashes in the overlay for ~1.5s
7. Overlay dismisses
8. Entry saved to SQLite
9. Claude runs async: cleans transcript, analyzes for sub-step suggestions + completion detection (single combined API call)

**Sub-step expand/collapse:** The sub-steps list is collapsible. Defaults to showing up to 3 incomplete steps. A small toggle expands to show all (including completed).

**If no current task:** Overlay shows the first-run prompt — "What are you working on?" with a button to create a task (switches to Mode B).

### Mode B — New Task (⌘⇧⌥Space)

```
┌─────────────────────────────────────────┐
│  New Task                               │
│  ─────────────────────────────────────  │
│  [ What are you working on?           ] │  ← text input, focused
│                                         │
│  Sub-steps (optional)                   │
│  [ Add a step...                      ] │
│    · Register as vendor          ×   │
│    · Complete terms of service      ×   │
│    · Submit 1065                    ×   │
│  [ + Add step ]                         │
│  ─────────────────────────────────────  │
│  [ Start Task ]                         │
└─────────────────────────────────────────┘
```

**Behavior:**
- User can type task name or click an in-overlay mic icon to speak it (Whisper transcribes via IPC)
- Sub-steps can be typed manually or spoken as a list ("first I need to... then I need to...") — Claude parses spoken input into discrete items
- Voice input in Mode B uses a separate in-overlay mic button with DOM-level recording (since this overlay has focus for text input)
- "Start Task" creates a new task and a new session, sets it as the current task
- The previously current task (if any) remains `status=active` — it is **not** auto-completed. User can switch back to it anytime from the task rail.

### Shared Overlay Behavior
- Window appears at last-saved position (default: 24px from top-left of primary screen)
- If saved position is off-screen (e.g., disconnected monitor), reset to default position on primary screen
- Click and drag anywhere on the overlay to reposition; new position saved immediately
- Dark frosted glass background, rounded corners, subtle drop shadow
- Pastel accent colors for active states and interactive elements

---

## Surface 2 — Main Log Window

Opened via `⌘⇧L` or tray menu. A standard resizable app window, minimum 720×500px.

### Layout

```
┌──────────────┬────────────────────────────────────────┐
│ TASKS        │  Filing paperwork for Acme Co            │
│ ──────────── │  Session: 47 min · Total: 1h 23m       │  ← subtle time
│ Today        │  ─────────────────────────────────────  │
│  ● Acme Co ←  │  SUB-STEPS                             │
│  ○ Side Project   │  ✓ Register as vendor               │
│              │  ✓ Complete terms of service            │
│ Yesterday    │  ○ Submit 1065               [ + Add ]  │
│  ✓ Pebble    │  ─────────────────────────────────────  │
│  ✓ HECVAT    │  LOG                                    │
│              │  — Session 1 · Mar 10 ——————————————   │
│              │  2:30pm  Started task                   │
│              │  2:45pm  Registered as vendor        │
│              │                                         │
│              │  SESSION SUMMARY · 32 min               │
│              │  Completed DMC registration...          │
│              │  — Session 2 · Mar 11 ——————————————   │
│              │  9:14am  Completed terms of service     │
│              │  9:31am  Reviewed privacy policy draft  │
│              │  ─────────────────────────────────────  │
│              │  [ End Session ]  [ Mark Complete ]     │
└──────────────┴────────────────────────────────────────┘
```

### Left Rail — Task List
- Grouped by date (Today, Yesterday, earlier dates)
- `●` = current task (the one shown in overlay), `○` = active but not current, `✓` = completed
- Click any task to view it in the main panel
- Clicking a non-current task shows its detail with a **"Resume Task"** button — clicking that sets it as the current task and starts a new session
- Tasks sorted newest-first within each group

### Main Panel — Task Detail

**Header:** Task title (editable inline), session duration + total time across all sessions (subtle, muted)

**Sub-steps section:**
- Checklist, checkable inline
- Drag to reorder
- Click to edit text inline
- `+ Add` button appends a new step
- Completed items move to bottom, struck through and dimmed
- "Suggest steps" button (wand icon) → calls Claude with task title + existing log entries to suggest additional steps

**Log section:**
- Timestamped entries, newest at bottom
- Each entry shows cleaned transcript text (falls back to raw transcript if cleanup hasn't completed)
- Hover reveals a small edit icon (pencil) to correct transcription errors inline
- No delete — log is append-only (keeps accountability intact)
- Multi-session tasks show session boundaries as dividers with the session's summary inline after each ended session

**End Session button:**
- Ends the current session (does NOT mark the task as completed)
- Triggers Claude to generate summary
- Summary appears inline below the session's log entries after ~3–5s
- Task remains active — user can resume later (which starts a new session)

**Mark Complete button:**
- Separate from End Session — explicitly marks the task as done
- Ends the active session if one is running (with summary), then sets `status=completed` and `ended_at`

**Resume Task button:**
- Shown when viewing a non-current task (whether active or completed)
- Sets this task as the current task, starts a new session
- If the task was completed, flips status back to `active` and clears `ended_at`

### Session Summary (inline, between sessions in log)
```
─────────────────────────────────────────
SESSION SUMMARY  ·  47 min  ·  9:14–10:01am

Completed vendor registration and terms of
service. Privacy policy reviewed but not submitted.
1065 still pending — likely the next step.

Completed: 2 of 3 sub-steps
─────────────────────────────────────────
```

### First-Run / Empty State

When the app opens with no tasks:
```
┌────────────────────────────────────────────┐
│                                            │
│          What are you working on?          │
│                                            │
│   Create your first task to get started.   │
│   Press ⌘⇧⌥Space or click below.          │
│                                            │
│          [ + Create a Task ]               │
│                                            │
└────────────────────────────────────────────┘
```

---

## Surface 3 — Tray

- Tray icon: simple dot or monogram, lights up when a task is active
- Hover tooltip: current task name, or "No active task"
- Left click: open main log window
- Right click menu:
  - **Current task name** (grayed, non-clickable label)
  - Open Log  `⌘⇧L`
  - New Task  `⌘⇧⌥Space`
  - Log Update  `⌘⇧Space`
  - ─────
  - End Session
  - Mark Task Complete
  - ─────
  - Quit Focus

---

## AI Integration

### 1. Transcription (Whisper)
- Triggered immediately after recording stops (user clicks stop or presses `⌘⇧Space` again)
- Raw audio sent to `whisper-1` via OpenAI API from the **main process** (API key never touches renderer)
- Raw transcript stored as `log_entries.transcript`
- Audio buffer discarded after transcription — not persisted

### 2. Transcript Cleanup + Analysis (Claude) — Single Combined Call
- Triggered after Whisper transcript is saved
- **One API call** handles three things:
  1. **Cleanup:** Fix grammar and filler words, preserve meaning exactly
  2. **Completion detection:** Check if the transcript implies any existing sub-steps were completed
  3. **Suggestions:** Suggest 1–2 concrete next sub-steps the user hasn't mentioned yet

- System prompt:
  ```
  You are analyzing a voice-transcribed work log entry for a task tracking app.

  Given the task context and the new transcript, return a JSON object with:
  1. "cleaned_text": The transcript with grammar and filler words fixed. Preserve meaning exactly. Just the cleaned text, no commentary.
  2. "completed_substep_ids": Array of substep IDs that the transcript clearly and unambiguously indicates were finished. Only include if you are highly confident. When in doubt, do not include.
  3. "suggested_substeps": Array of 1-2 brief, specific next sub-steps the user hasn't mentioned. Empty array if none are obvious.
  ```

- Input: task title + all sub-steps (with IDs) + last 5 log entries + new raw transcript
- Output handling:
  - `cleaned_text` → saved to `log_entries.cleaned_text`, updates in UI
  - `completed_substep_ids` → sub-steps at or above the confidence threshold (0.85) are
    marked complete automatically. Below the threshold, Electron shows a confirmation
    toast; the shared Edge Function path used by web and iOS discards them.
  - `suggested_substeps` → inserted directly as new incomplete sub-steps

- Accuracy is critical for completion detection — false positives erode trust. When in doubt, Claude should not suggest completion.

> **Implementation note (2026-07-25):** this section previously specified
> "never auto-check" completion toasts and ghost sub-steps accepted via `+`.
> Neither was ever wired up: the suggestion UI existed on web and Electron but was
> fed by an event nothing emitted, and both backends auto-applied results. The spec
> has been corrected to describe actual behaviour, and the dead suggestion UI was
> removed. If confirm-before-apply is wanted later it needs: a suggestion path in
> `supabase/functions/transcribe`, which currently drops sub-threshold matches, and
> an actionable toast on iOS, which today cannot render buttons.

### 3. End-of-Session Summary (Claude)
- Triggered when user clicks "End Session"
- System prompt: "Summarize this work session concisely: what was accomplished, what's still pending, and what the likely next step is. 2–4 sentences max."
- Input: task title + all sub-steps with completion status + session's log entries (filtered by `session_id`)
- Output: stored in `sessions.summary`, rendered inline in log view between session dividers

### Error Handling
- If Whisper fails: show error toast "Transcription failed — try again", keep overlay open so user can re-record
- If Claude cleanup/analysis fails: fall back to showing raw Whisper transcript as-is, skip suggestions and completion detection silently
- If Claude session summary fails: show error toast "Summary generation failed", store null summary — session still ends normally
- If SQLite write fails: show error toast, do not dismiss overlay, allow retry

---

## Task Lifecycle

```
         Create task (⌘⇧⌥Space)
                  │
                  ▼
            ┌──────────┐
            │  active   │ ← status in DB
            │ (current) │ ← selected in store
            └────┬─────┘
                 │
        ┌────────┼─────────┐
        │        │         │
   log entries   │    end session
        │        │         │
        │   switch to      ▼
        │   another    [active, no session]
        │   task           │
        │    │        resume (new session)
        │    │             │
        │    ▼             │
        │  [active,   ◄────┘
        │  not current]
        │
        │   mark complete
        │        │
        │        ▼
        │  ┌────────────┐
        │  │ completed   │
        │  └─────┬──────┘
        │        │
        │   resume task
        │   (from rail)
        │        │
        └────────┘
```

- `status` in DB is `active` or `completed` — that's it
- The store's `activeTaskId` determines which task is **current** (shown in overlay)
- Multiple tasks can be `status=active` simultaneously (you just aren't focused on them right now)
- Switching to another task does NOT complete the previous one
- Completed tasks can be resumed from the task rail — sets status back to `active`, starts a new session
- A task without an active session can still receive log entries if it's the current task (a new session is auto-created)

---

## State Management

Single global store (Zustand), with the main process as source of truth:

```
currentTaskId     string | null       ← the ONE task shown in overlay
activeSession     Session | null
tasks             Task[]
overlayMode       'hidden' | 'task' | 'new-task'
overlayPosition   { x, y }
isRecording       bool
isTranscribing    bool
```

**Architecture:** The main process holds the authoritative state. Renderer windows request state and receive updates via IPC. This avoids sync issues between two independent Zustand stores.

- Renderer → main: `ipc.invoke('action', payload)` (e.g., create task, save entry, start recording)
- Main → renderers: `ipc.send('state-update', newState)` broadcast after any state change
- Each renderer maintains a local Zustand store that reflects the main process state (read-heavy, write-through)

---

## File Structure

```
├── .env                  # API keys (git-ignored)
├── electron/
│   ├── main.ts           # app lifecycle, tray, windows, global shortcuts
│   ├── preload.ts        # IPC bridge
│   ├── ipc-handlers.ts   # handlers for audio→Whisper, Claude calls, DB writes
│   ├── db.ts             # SQLite database setup + query functions
│   └── state.ts          # main-process state management, broadcasts to renderers
├── src/
│   ├── overlay/
│   │   ├── Overlay.tsx        # root overlay component, mode switcher
│   │   ├── TaskOverlay.tsx    # task view + mic button + recording state
│   │   ├── NewTaskMode.tsx    # task creation UI
│   │   └── Waveform.tsx       # animated waveform component
│   ├── app/
│   │   ├── App.tsx            # main window root
│   │   ├── TaskRail.tsx       # left sidebar task list
│   │   ├── TaskDetail.tsx     # main panel
│   │   ├── SubstepList.tsx    # checklist with drag-to-reorder
│   │   ├── LogTimeline.tsx    # timestamped entry list
│   │   ├── SessionSummary.tsx # end-of-session summary block
│   │   └── EmptyState.tsx     # first-run / no tasks view
│   ├── lib/
│   │   ├── audio.ts           # audio capture (renderer-side, sends buffer via IPC)
│   │   ├── store.ts           # Zustand store (renderer-side, synced from main)
│   │   └── ipc.ts             # typed IPC helpers for renderer
│   └── shared/
│       └── types.ts           # Task, SubStep, LogEntry, Session types
└── data/
    └── focus.db               # SQLite database file (git-ignored)
```

---

## Build Order

1. **Electron shell + build tooling** — Electron Forge + Vite scaffold, tray, two windows (overlay + main), global shortcuts wired, IPC bridge, verify `better-sqlite3` native module compiles for Electron's Node version
2. **SQLite + data layer** — schema creation, `db.ts` with CRUD functions, `.env` loading in main process
3. **State management** — main-process state, IPC broadcast to renderers, renderer Zustand stores synced
4. **Overlay UI** — task overlay (with collapsible sub-steps, mic button, recording/transcribing states), new-task mode, positioning/drag logic, first-run empty state
5. **Audio + Whisper** — mic capture in renderer, audio buffer sent via IPC, Whisper API call in main process, transcript returned
6. **Main log window** — task rail (with current/active/completed distinction), detail panel, log timeline with session dividers, inline editing, Resume/End Session/Mark Complete buttons, empty state
7. **Claude integration** — combined cleanup+analysis call, completion detection toasts, sub-step suggestions as ghost items, end-of-session summaries
8. **Polish** — animations, tray tooltip, multi-monitor position safety, error toasts, keyboard nav, edge cases
