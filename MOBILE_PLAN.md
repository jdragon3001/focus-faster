# Focus iOS — Mobile App Build Plan

## Decision: Native Swift / SwiftUI

### Why Not Cross-Platform?

All four must-have native features (Action Button, WidgetKit, Siri Shortcuts, Live Activities) require Swift code in iOS app extensions. These extensions run as **separate processes** from the main app — they cannot execute JavaScript, Dart, or Kotlin. The UI must be SwiftUI. This is an iOS architectural constraint, not a tooling limitation.

A cross-platform framework (React Native, Flutter) would still require the same Swift code for all four features, plus a bridging layer on top. The "shareable" code with the existing web app is ~10% (types, Zustand store logic) — thin wrappers around Supabase SDK calls that are nearly identical between `supabase-js` and `supabase-swift`. The domain logic (transcript cleanup, substep analysis, session summaries) already lives in Edge Functions, shared by all clients.

| Factor | Swift Native | React Native (Expo) |
|--------|-------------|-------------------|
| Action Button / App Intents | First-class | Custom Swift bridge required |
| WidgetKit Widgets | First-class | Swift extension + bridge lib |
| Siri Shortcuts | First-class | Custom TurboModule needed |
| Live Activities / Dynamic Island | First-class | Swift extension + community lib |
| Supabase SDK | Official `supabase-swift` | Official `supabase-js` |
| Code reuse with web | ~0% UI, types regenerated | ~10% (stores, types) |
| Build complexity | Xcode only | Expo + Xcode + Metro + CocoaPods |
| New iOS API adoption | Day one | Weeks to months |
| Audio recording | Native AVFoundation | Library layer (`expo-av`) |
| Maintenance burden | Low — one language, one toolchain | Medium — two runtimes, bridge ecosystem |

### What IS Shared

- **Supabase backend** — 100% reused. Same Postgres schema, RLS policies, triggers, pg_cron sweeper
- **Edge Functions** — 99% reused. `transcribe`, `voice-command`, `new-task`, `report-summary` accept base64 audio + JWT, return structured results. One prerequisite fix: the mimeType detection in all three audio-handling functions uses `mimeType?.includes('mp4')` which does not match `audio/m4a`. A 1-line fix in each function adds `m4a` to the check (see "Prerequisite: Edge Function Fix" below)
- **Auth system** — Same Supabase Auth. `supabase-swift` handles email/password, Sign in with Apple, OAuth
- **Realtime subscriptions** — Same channel API. `supabase-swift` uses `AsyncSequence`-based channels

---

## Architecture

### Pattern: MVVM + Repository with `@Observable`

TCA is overkill for Focus's moderate-complexity CRUD + voice interaction. MVVM with `@Observable` (Swift 5.9+) provides:
- Natural SwiftUI integration without Combine wrappers
- Precise view invalidation (only views reading changed properties re-render)
- Clean testability via protocol-based repository injection
- Familiar pattern that maps closely to the existing Zustand stores

Data flow: `SwiftUI View → ViewModel (@Observable) → Repository (protocol) → Data Source (Supabase SDK)`

### Process Architecture

```
┌──────────────────────────────────────────────────────────────┐
│                    Main App Process                          │
│  ┌───────────┐  ┌──────────────┐  ┌───────────────────────┐ │
│  │ SwiftUI   │  │ ViewModels   │  │ Services              │ │
│  │ Views     │→ │ (@Observable)│→ │ SupabaseService       │ │
│  │           │  │              │  │ AudioService (actor)   │ │
│  │           │  │              │  │ SyncService            │ │
│  └───────────┘  └──────────────┘  └───────────────────────┘ │
│                         ↕ App Group (UserDefaults + Files)   │
├──────────────────────────────────────────────────────────────┤
│              Widget Extension Process                        │
│  ┌──────────────────┐  ┌──────────────────────────────────┐ │
│  │ WidgetKit        │  │ Live Activities (ActivityKit)    │ │
│  │ Home/Lock Screen │  │ Dynamic Island + Lock Screen     │ │
│  │ SwiftUI Timeline │  │ SwiftUI Compact/Expanded/Minimal │ │
│  └──────────────────┘  └──────────────────────────────────┘ │
├──────────────────────────────────────────────────────────────┤
│              App Intents (compiled into main app)            │
│  ┌──────────────────────────────────────────────────────────┐│
│  │ LogUpdateIntent · StartSessionIntent · QuickStatusIntent ││
│  │ AppShortcutsProvider (Siri phrases, Action Button)       ││
│  └──────────────────────────────────────────────────────────┘│
└──────────────────────────────────────────────────────────────┘
          ↕ HTTPS (JWT auth)
┌──────────────────────────────────────────────────────────────┐
│                Supabase (shared backend)                     │
│  Postgres + RLS │ Edge Functions │ Auth │ Realtime │ Storage │
└──────────────────────────────────────────────────────────────┘
```

---

## Project Structure

```
ios/                                    ← New directory in repo root
├── Focus.xcodeproj                     ← Xcode project
├── Focus/                              ← Main app target
│   ├── FocusApp.swift                  ← @main entry, scene config
│   ├── Info.plist
│   ├── Assets.xcassets
│   │
│   ├── Models/
│   │   ├── FocusTask.swift             ← Domain models (mirrors types.ts)
│   │   ├── Group.swift
│   │   ├── Session.swift
│   │   ├── LogEntry.swift
│   │   ├── SubStep.swift
│   │   └── UserSettings.swift
│   │
│   ├── Repositories/
│   │   ├── TaskRepository.swift        ← Protocol + Supabase implementation
│   │   ├── SessionRepository.swift
│   │   ├── GroupRepository.swift
│   │   ├── SubStepRepository.swift
│   │   └── LogEntryRepository.swift
│   │
│   ├── Services/
│   │   ├── SupabaseService.swift       ← Client init (base)
│   │   ├── SupabaseService+Auth.swift  ← Auth methods (login, register, Sign in with Apple)
│   │   ├── SupabaseService+Realtime.swift ← Realtime channel setup
│   │   ├── RealtimeManager.swift       ← Owns all channel subscriptions, foreground/background lifecycle
│   │   ├── AudioService.swift          ← AVAudioRecorder + metering (actor)
│   │   ├── TranscriptionService.swift  ← Edge Function caller (transcribe, voice-command, new-task)
│   │   ├── VoiceCommandExecutor.swift  ← Dispatches voice-command actions across repositories
│   │   ├── SessionHeartbeat.swift      ← Background timer, app lifecycle hooks, session recovery
│   │   ├── FocusNavigationManager.swift ← @Observable singleton for intent/deep-link navigation
│   │   └── ReportService.swift         ← report-summary Edge Function caller
│   │
│   ├── ViewModels/
│   │   ├── DashboardViewModel.swift    ← Task list + group filter + search
│   │   ├── TaskDetailViewModel.swift   ← Substeps, sessions, log entries, recording
│   │   ├── VoiceLogViewModel.swift     ← Recording state machine, waveform data
│   │   ├── NewTaskViewModel.swift      ← Task creation (typed + voice)
│   │   ├── ReportsViewModel.swift      ← Date range, group filter, summary
│   │   ├── AuthViewModel.swift         ← Login, register, session management
│   │   └── SettingsViewModel.swift     ← User settings CRUD
│   │
│   ├── Views/
│   │   ├── Dashboard/
│   │   │   ├── DashboardView.swift     ← NavigationSplitView (list + detail)
│   │   │   ├── TaskListView.swift      ← Grouped, filtered, searchable
│   │   │   └── TaskRowView.swift       ← ● current / ○ active / ✓ completed
│   │   │
│   │   ├── TaskDetail/
│   │   │   ├── TaskDetailView.swift    ← Title, timer, substeps, log timeline
│   │   │   ├── SubStepListView.swift   ← Checkbox, inline edit, drag reorder
│   │   │   ├── LogTimelineView.swift   ← Chronological entries grouped by session
│   │   │   └── SessionSummaryView.swift
│   │   │
│   │   ├── VoiceLog/
│   │   │   ├── VoiceLogSheet.swift     ← Modal sheet for recording
│   │   │   └── WaveformView.swift      ← Live audio visualization
│   │   │
│   │   ├── NewTask/
│   │   │   ├── NewTaskSheet.swift      ← Task creation modal
│   │   │   └── SubStepInputView.swift  ← Add/remove substep rows
│   │   │
│   │   ├── Reports/
│   │   │   └── ReportsView.swift       ← Date presets, group filter, summary
│   │   │
│   │   ├── Auth/
│   │   │   ├── LoginView.swift
│   │   │   └── RegisterView.swift
│   │   │
│   │   ├── Settings/
│   │   │   └── SettingsView.swift
│   │   │
│   │   └── Components/
│   │       ├── RecordButton.swift      ← Mic button with pulse animation
│   │       ├── GroupPicker.swift        ← Group selector
│   │       ├── TimerDisplay.swift      ← Live session + total duration
│   │       ├── ToastView.swift         ← Completion suggestions, errors
│   │       └── EmptyStateView.swift
│   │
│   ├── DesignSystem/
│   │   ├── Tokens.swift                ← Colors, spacing, typography, radii
│   │   └── Theme.swift                 ← Environment-based theming
│   │
│   └── Intents/
│       ├── LogUpdateIntent.swift       ← "Log a voice update" (Action Button primary)
│       ├── StartSessionIntent.swift    ← "Start working on [task]"
│       ├── QuickStatusIntent.swift     ← "What am I working on?"
│       ├── NewTaskIntent.swift         ← "Create a new task in Focus"
│       └── FocusShortcuts.swift        ← AppShortcutsProvider (Siri phrase registration)
│
├── FocusWidget/                        ← Widget Extension target
│   ├── FocusWidgetBundle.swift         ← Widget + Live Activity bundle
│   ├── CurrentTaskWidget.swift         ← Home/Lock screen widget (task + timer + substeps)
│   ├── QuickLogWidget.swift            ← Interactive widget with "Log Update" button
│   ├── FocusLiveActivity.swift         ← Dynamic Island + Lock Screen live activity
│   ├── ActivityAttributes.swift        ← FocusActivityAttributes (static + dynamic state)
│   └── Assets.xcassets
│
├── Shared/                             ← Shared via App Group (used by app + widget + intents)
│   ├── SharedDefaults.swift            ← App Group UserDefaults wrapper
│   ├── SharedModels.swift              ← Lightweight models readable by extensions
│   └── AppGroupConstants.swift         ← Group ID, suite name constants
│
└── FocusTests/                         ← Unit + integration tests
    ├── Repositories/
    ├── ViewModels/
    ├── Services/
    └── Intents/
```

---

## Design System

### Color Tokens (mapped from web `index.css`)

```swift
// Tokens.swift
import SwiftUI

enum FocusColor {
    // Backgrounds
    static let bgPrimary = Color(hex: "#0f172a")       // --color-bg-primary
    static let bgSecondary = Color(hex: "#1e293b")     // --color-bg-secondary
    static let bgTertiary = Color(hex: "#334155")      // --color-bg-tertiary
    static let bgApp = Color(hex: "#0a0a0c")           // html.dark body bg

    // Text
    static let textPrimary = Color(hex: "#e2e8f0")     // --color-text-primary
    static let textSecondary = Color(hex: "#94a3b8")   // --color-text-secondary
    static let textMuted = Color(hex: "#64748b")       // --color-text-muted

    // Accents
    static let accentBlue = Color(hex: "#7dd3fc")      // --color-accent-blue
    static let accentPurple = Color(hex: "#c4b5fd")    // --color-accent-purple
    static let accentGreen = Color(hex: "#86efac")     // --color-accent-green
    static let accentAmber = Color(hex: "#fcd34d")     // --color-accent-amber
    static let accentRose = Color(hex: "#fda4af")      // --color-accent-rose

    // Border
    static let border = Color(hex: "#334155")          // --color-border
}

enum FocusSpacing {
    static let xs: CGFloat = 4
    static let sm: CGFloat = 8
    static let md: CGFloat = 12
    static let lg: CGFloat = 16
    static let xl: CGFloat = 24
    static let xxl: CGFloat = 32
}

enum FocusRadius {
    static let sm: CGFloat = 6
    static let md: CGFloat = 10
    static let lg: CGFloat = 16
    static let xl: CGFloat = 20
}
```

### Typography

System font (San Francisco) — matches the web app's `-apple-system` stack. No custom fonts needed.

### Design Direction

- Dark mode by default (matches web + Electron). Light mode support as a setting.
- Muted, low-contrast backgrounds with pastel accents
- Generous whitespace, subtle borders, minimal chrome
- Time displays and metadata are very subtle (`textMuted` color)
- Frosted glass (`ultraThinMaterial`) for modal sheets

---

## Data Model Mapping

**Canonical source: Postgres schema** (not `src/shared/types.ts`, which uses Electron-era field names like `order` instead of the Postgres column `sort_order`). Generate Swift types via `supabase gen types swift --project-id YOUR-PROJECT-REF` and hand-tune the domain models from that output.

| Postgres Table | Swift Model | Notes |
|-----------|-------|-------|
| `tasks` | `FocusTask` | Renamed to avoid collision with Swift's `Task` |
| `groups` | `FocusGroup` | Renamed to avoid collision with `GroupBox` |
| `substeps` | `SubStep` | Uses `sort_order` (not `order`) |
| `sessions` | `FocusSession` | Renamed to avoid collision |
| `log_entries` | `LogEntry` | |
| `user_settings` | `UserSettings` | JSONB `settings` column |

All models conform to `Codable`, `Identifiable`, `Hashable`. Field names must match the Postgres column names exactly (e.g., `sort_order`, `created_at`, `ended_at`) for PostgREST queries to work.

---

## Edge Function Integration

### Prerequisite: Edge Function Fix (before starting iOS development)

The mimeType detection in `transcribe`, `voice-command`, and `new-task` functions uses `mimeType?.includes('mp4')` to determine the file extension sent to Whisper. iOS sends `audio/m4a` which does NOT contain `mp4`, causing the functions to default to `.webm` — sending M4A bytes with a WebM filename breaks Whisper transcription.

**Fix** (1-line change in each of 3 files):
```typescript
// Before:
const ext = mimeType?.includes('mp4') ? 'mp4' : 'webm';
// After:
const ext = mimeType?.includes('mp4') || mimeType?.includes('m4a') ? 'm4a' : mimeType?.includes('ogg') ? 'ogg' : 'webm';
```

Files: `supabase/functions/transcribe/index.ts`, `supabase/functions/voice-command/index.ts`, `supabase/functions/new-task/index.ts`.

### Edge Function Endpoints

| Function | iOS Usage | Input | Response |
|----------|-----------|-------|----------|
| `transcribe` | Voice log recording | `{ audio: base64, mimeType: "audio/mp4", taskId, sessionId }` | `{ transcript, logEntry }` — Claude analysis runs server-side and writes results directly to DB; substep changes arrive via Realtime, NOT in this response |
| `voice-command` | Global voice command | `{ audio: base64, mimeType: "audio/mp4", current_task_id, current_group_id, intent }` | `{ commandId, transcript, actions[], summary }` — client must execute returned actions |
| `new-task` | Voice-driven task creation | `{ audio: base64, mimeType: "audio/mp4", group_id? }` | `{ task, transcript }` (HTTP 201) |
| `report-summary` | Reports page summary | `{ start_date, end_date, group_id? }` | `{ summary: string \| null }` |

**mimeType**: Send `audio/mp4` (technically correct for AAC-in-M4A container, and matches the existing `includes('mp4')` check as a fallback).

**Payload size limit**: Supabase Edge Functions have a ~6MB request body limit. Base64 inflates by 33%, so max raw audio is ~4.5MB. At 64kbps AAC (voice quality), this is ~7 minutes of recording. The iOS `AudioService` enforces a 5-minute hard stop.

**Auth**: `supabase-swift`'s `functions.invoke` automatically includes `Authorization: Bearer <jwt>`. Edge Functions validate via `getUser(req)` server-side. CORS headers are present but irrelevant for native apps.

**Swift calling pattern**: `supabase-swift` uses `try await` (throws on HTTP errors), not `{ data, error }`. The `TranscriptionService` must define `Codable` response structs for each function's return type.

---

## Native Feature Implementation

### 1. Action Button (iPhone 15 Pro+, all iPhone 16 models)

The Action Button is configured by the user in Settings → Action Button. Focus registers an `AppIntent` via `AppShortcutsProvider` — this is required for the intent to appear as an Action Button option. Without `AppShortcutsProvider` registration, the intent will NOT appear in Settings.

```swift
struct LogVoiceUpdateIntent: AppIntent {
    static var title: LocalizedStringResource = "Log Voice Update"
    static var description = IntentDescription("Record a voice update for your current task in Focus")
    static var openAppWhenRun: Bool = true

    func perform() async throws -> some IntentResult {
        FocusNavigationManager.shared.openVoiceLog()
        return .result()
    }
}
```

`FocusNavigationManager` is an `@Observable` singleton that drives navigation state. Defined in Phase 0, used by intents and deep links to coordinate which sheet/view to present.

One press of the Action Button → app opens directly to the voice recording sheet → user speaks → done.

### 2. WidgetKit Widgets

**Home Screen Widget (small/medium):** Shows current task name, elapsed session time (using `Text(date, style: .timer)` for live updates without timeline refreshes), substep progress bar, and group color accent. Note: `systemSmall` is a single tap target (opens app); interactive buttons require `systemMedium` or larger.

**Lock Screen Widget (circular/rectangular):** Shows task name and timer. Interactive buttons are inactive until the device is unlocked.

**Interactive Widget (medium/large):** Includes a "Log Update" button that triggers `LogVoiceUpdateIntent`, opening the app to the recording sheet. Requires iOS 17+ for `Button(intent:)` support.

**Required widget modifiers:** All widgets must use `containerBackground` modifier (iOS 17 requirement — builds will warn/error without it).

Data flow: Main app writes `SharedTaskState` to App Group `UserDefaults` as a single `Codable` JSON blob (atomic write) → Widget reads via `TimelineProvider` → `Text(date, style: .timer)` renders live timer → Main app calls `WidgetCenter.shared.reloadTimelines(ofKind:)` after every state write to trigger widget refresh.

**Refresh budget:** Widgets get ~40-70 refreshes per day (Apple-managed). `Text(date, style: .timer)` renders live regardless. Task name and substep changes update on the next refresh cycle or when explicitly triggered via `reloadTimelines`.

### 3. Live Activities / Dynamic Island

Activated when a session is in progress. Requires `NSSupportsLiveActivities = YES` in Info.plist.

```swift
struct FocusActivityAttributes: ActivityAttributes {
    let taskTitle: String
    let taskId: String
    let groupColor: String?

    struct ContentState: Codable, Hashable {
        var sessionStartedAt: Date
        var substepsCompleted: Int
        var substepsTotal: Int
    }
}
```

Note: `lastLogText` intentionally excluded from `ContentState` — transcript text may contain sensitive work details visible on the lock screen. Substep counts are sufficient.

**Dynamic Island compact:** Task name (leading) + elapsed time (trailing)
**Dynamic Island expanded:** Task name, substep progress, "Log Update" button — button must use `LiveActivityIntent` protocol (not `AppIntent`) to work in Live Activity context
**Lock Screen banner:** Task name, live timer, substep count

**Critical constraints:**
- **8-hour maximum on Dynamic Island**, 12 hours on Lock Screen. After that, iOS automatically ends the activity. Sessions longer than 8h lose Dynamic Island presence — handle gracefully with a toast explaining the limitation.
- **Update throttling (iOS 18+):** Minimum 5-15 second interval between updates. Timer rendering via `Text(date, style: .timer)` is unaffected (client-side). Substep updates are throttled.
- **App killed = updates stop.** `Activity.update()` requires the app process to be alive. If iOS terminates the app (memory pressure, user force-quit), updates cease. Post-launch: implement APNs push-based Live Activity updates as fallback.
- **Post-end visibility:** After ending, the Live Activity remains on Lock Screen for up to 4 hours (configurable via `dismissalPolicy`).
- Set `NSSupportsLiveActivitiesFrequentUpdates = YES` in Info.plist for less aggressive throttling.

Updates pushed via `Activity.update(contentState:)` when substeps change or the session ends.

### 4. Siri Shortcuts

```swift
struct FocusShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: LogVoiceUpdateIntent(),
            phrases: [
                "Log an update in \(.applicationName)",
                "Record a voice log in \(.applicationName)"
            ],
            shortTitle: "Log Update",
            systemImageName: "mic.fill"
        )
        AppShortcut(
            intent: QuickStatusIntent(),
            phrases: [
                "What am I working on in \(.applicationName)",
                "Current task in \(.applicationName)"
            ],
            shortTitle: "Current Task",
            systemImageName: "checkmark.circle"
        )
        AppShortcut(
            intent: NewTaskIntent(),
            phrases: [
                "Start a new task in \(.applicationName)",
                "Create a task in \(.applicationName)"
            ],
            shortTitle: "New Task",
            systemImageName: "plus.circle"
        )
    }
}
```

"Hey Siri, log an update in Focus" → app opens to voice recording sheet.
"Hey Siri, what am I working on in Focus?" → Siri responds with current task name inline (no app open). `QuickStatusIntent` must conform to `ProvidesDialog` and set `openAppWhenRun = false` to respond inline. Must handle empty App Group state gracefully ("No current task. Open Focus to get started.").

**Required:** Call `AppShortcutsProvider.updateAppShortcutParameters()` whenever the task list changes, so Siri can re-fetch parameter options.

---

## Key Dependencies

| Package | Purpose | Source |
|---------|---------|--------|
| [`supabase-swift`](https://github.com/supabase/supabase-swift) | Auth, PostgREST, Realtime, Storage, Edge Functions | SPM (first-party, production-ready) |
| [`Factory`](https://github.com/hmlongco/Factory) | Lightweight dependency injection for testability | SPM |

No other third-party dependencies are needed. AVFoundation, WidgetKit, ActivityKit, and App Intents are all Apple frameworks included in the iOS SDK.

---

## Required Entitlements and Capabilities

| Capability | Entitlement / Key | Required For | Target |
|-----------|-------------------|-------------|--------|
| **App Groups** | `com.apple.security.application-groups` | Widget + App data sharing | Main app + Widget extension |
| **Siri** | `com.apple.developer.siri` | `AppShortcutsProvider`, Siri phrases, Action Button | Main app |
| **Push Notifications** | `aps-environment` | Live Activity push updates (post-MVP) | Main app + Widget extension |

### Info.plist Keys (required)

| Key | Value | Required For |
|-----|-------|-------------|
| `NSMicrophoneUsageDescription` | "Focus uses your microphone to record voice updates for your tasks." | Audio recording — app will crash without this |
| `NSSupportsLiveActivities` | `YES` | Live Activities — silently disabled without this |
| `NSSupportsLiveActivitiesFrequentUpdates` | `YES` | Less aggressive update throttling |

### API Key Configuration

Use `.xcconfig` files for `SUPABASE_URL` and `SUPABASE_ANON_KEY`, referenced from build settings and injected at compile time. Add `ios/*.xcconfig` to `.gitignore`. The anon key is intentionally publishable (works only with RLS). The service role key must NEVER be in the iOS app — all privileged operations go through Edge Functions.

---

## Offline Strategy

### Phase 1 (MVP): Online-only with lightweight local cache

**Important:** `supabase-swift` does NOT cache query results. It is a thin HTTP client over PostgREST. When offline, queries fail. The app must implement its own cache layer.

- **Local cache:** Write last-fetched tasks, groups, substeps, and active session to a local JSON file (or UserDefaults) after every successful fetch. Serve from cache when network requests fail. This provides read-only access to the user's current state during brief offline periods.
- **Audio recording queue:** Store recorded audio files locally when offline. Upload on connectivity return. Files stored in a private directory with `NSFileProtectionComplete` (encrypted when device locked). Enforce queue limits: max 50 recordings, max 200MB total, max 7-day age. Delete audio files immediately after successful upload.
- **Offline indicator:** Show clear UI when offline. Disable voice commands (require Edge Functions).
- **Network monitoring:** Use `NWPathMonitor` to detect connectivity changes and trigger queued uploads.

### Phase 2 (Post-launch): Full offline sync

Evaluate PowerSync (`powersync-swift`) for embedded SQLite + automatic sync queue. If using PowerSync or SwiftData, set `NSFileProtectionComplete` on the database file and exclude it from iCloud/iTunes backups via `URLResourceValues.isExcludedFromBackup`.

---

## Build Phases

### Phase 0: Project Scaffold (blocks everything)

**Delivers:**
- Xcode project with three targets: `Focus` (main app), `FocusWidget` (widget extension), `FocusTests`
- SPM dependencies added: `supabase-swift`, `Factory`
- All entitlements configured: App Groups (`group.com.focusfaster.app`), Siri, Push Notifications (on all targets)
- All Info.plist keys: `NSMicrophoneUsageDescription`, `NSSupportsLiveActivities`, `NSSupportsLiveActivitiesFrequentUpdates`
- `.xcconfig` files for Supabase URL + anon key, added to `.gitignore`
- Code signing configured (provisioning profiles, certificates)
- `Shared/` directory with `SharedDefaults.swift` and `AppGroupConstants.swift`
- `DesignSystem/Tokens.swift` with full color palette, spacing, and radius values
- `FocusApp.swift` with basic `WindowGroup` scene, `scenePhase` observation placeholder, `onOpenURL` deep link handler
- `FocusNavigationManager.swift`: `@Observable` singleton driving navigation state (used by intents, deep links, and views)
- Domain models generated via `supabase gen types swift` and hand-tuned: `FocusTask`, `FocusGroup`, `SubStep`, `FocusSession`, `LogEntry`, `UserSettings`
- `SupabaseService.swift` base file + two extension files: `SupabaseService+Auth.swift` (empty), `SupabaseService+Realtime.swift` (empty) — prevents Phase 1 merge conflicts
- `RealtimeManager.swift`: service that owns all Supabase channel subscriptions, handles teardown on background and re-subscribe on foreground
- Basic navigation shell (`NavigationSplitView` placeholder)
- iOS 17.0 minimum deployment target

**SDK Spike (de-risks supabase-swift):**
Before committing to the architecture, verify in a test target:
1. Auth login with email/password
2. PostgREST query (fetch tasks)
3. Realtime subscription (receive a change)
4. Edge Function invocation with base64 payload

**Acceptance:**
- Project builds and runs on simulator
- Supabase client initializes without error
- SDK spike passes all 4 verifications
- App Group shared container is accessible from both main app and widget extension
- Design tokens render correctly in a preview
- Code signing works for device deployment

---

### Phase 1: Auth + Core Data (2 parallel agents)

#### Agent 1A: Authentication

**Files:** `AuthViewModel.swift`, `LoginView.swift`, `RegisterView.swift`, `SupabaseService+Auth.swift`

**Scope:**
- Email/password login and registration via `supabase-swift` Auth
- Sign in with Apple (native)
- Auth state observation via `auth.authStateChanges` AsyncSequence
- Token persistence in Keychain (handled by SDK, default `kSecAttrAccessibleAfterFirstUnlock`)
- `AuthGuard` view modifier (redirect to login if not authenticated)
- Logout with confirmation
- Widget extensions do NOT access Keychain tokens — they read cached state from App Group UserDefaults only

**Acceptance:** Register → login → session persists across app restart → logout → redirected to login.

#### Agent 1B: Repository Layer

**Files:** `TaskRepository.swift`, `SessionRepository.swift`, `GroupRepository.swift`, `SubStepRepository.swift`, `LogEntryRepository.swift`, `SupabaseService+Realtime.swift`, `RealtimeManager.swift`

**Scope:**
- Protocol definitions for all repositories (matches web store operations)
- Supabase PostgREST implementations for all CRUD operations
- `RealtimeManager`: consolidated channel subscriptions (not per-repository — one channel like the Electron app). Uses `AsyncSequence`-based channels with explicit `Task.cancel()` on teardown. Re-subscribes on `scenePhase == .active`.
- Per-task-detail subscriptions filtered by `task_id`, cancelled when navigating away
- Proper RLS-aware queries (SDK injects JWT automatically)
- Pagination for tasks (50 per page, matching web)
- Local cache writes: persist last-fetched data to local JSON for offline fallback

**Acceptance:** CRUD operations work against Supabase. Realtime changes from web app appear in iOS within seconds. Switching to airplane mode shows cached data, not empty screens.

#### Integration 1 (sequential, single agent)

1. Wire `SupabaseService` auth into repository clients (inject authenticated client)
2. Wire `AuthGuard` into `FocusApp.swift` navigation
3. Verify round-trip: login → fetch tasks → realtime update arrives → UI reflects change
4. Test: logout → repositories clear cached data → auth guard redirects to login

---

### Phase 2: Core UI (3 parallel agents)

#### Agent 2A: Dashboard (Task List)

**Files:** `DashboardView.swift`, `DashboardViewModel.swift`, `TaskListView.swift`, `TaskRowView.swift`, `GroupPicker.swift`, `EmptyStateView.swift`

**Scope:**
- `NavigationSplitView` with task list (sidebar) and task detail (content)
- Group filtering (tab bar or picker at top)
- Status filtering (active / completed)
- Search
- Task row: `●` current / `○` active / `✓` completed with group color accent
- Swipe actions: complete, delete
- Pull-to-refresh
- Empty state for no tasks

#### Agent 2B: Task Detail

**Files:** `TaskDetailView.swift`, `TaskDetailViewModel.swift`, `SubStepListView.swift`, `LogTimelineView.swift`, `SessionSummaryView.swift`, `TimerDisplay.swift`

**Scope:**
- Editable task title (inline)
- Group selector
- Live session timer + total duration display (subtle, muted styling)
- Substep list: checkbox toggle, inline edit, drag-to-reorder, add new, completed move to bottom
- Log timeline: chronological entries grouped by session, session dividers, session summaries
- Mark Complete / Reopen button
- Start Session / End Session button with confirmation

#### Agent 2C: New Task (typed only — voice input added in Phase 3)

**Files:** `NewTaskSheet.swift`, `NewTaskViewModel.swift`, `SubStepInputView.swift`

**Scope:**
- Modal sheet for task creation
- Title text field
- Substep list with add/remove
- Group selector (optional, defaults to current group)
- "Start Task" button: creates task + session, sets as current
- Mic button placeholder (disabled, labeled "Voice input coming soon") — wired in Phase 3 Integration

#### Integration 2 (sequential, single agent)

1. Inject real repositories into ViewModels (via Factory DI)
2. Wire `FocusNavigationManager` to `NavigationSplitView` selection state
3. Test full flow: login → see task list → tap task → see detail → create new task → task appears in list
4. Verify `NavigationSplitView` responsive behavior (iPhone vs iPad)
5. Verify `SharedDefaults` writes on `currentTaskId` changes (widget data prep)

---

### Phase 3: Voice + Audio + Session Management (3 agents — 3A and 3B parallel, then 3C sequential)

#### Agent 3A: Audio Recording

**Files:** `AudioService.swift`, `VoiceLogSheet.swift`, `VoiceLogViewModel.swift`, `WaveformView.swift`, `RecordButton.swift`

**Scope:**
- `AudioService` as a Swift actor: `startRecording()`, `stopRecording() → URL`, `getAudioLevel() → Float` (RMS metering for waveform)
- `AVAudioSession` configuration (`.record` category, handle interruptions from phone calls and Siri)
- Recording to M4A (AAC 64kbps mono) in a private app directory with `NSFileProtectionComplete`
- **5-minute hard stop** on recording duration (enforced by the 6MB Edge Function payload limit)
- Delete audio files immediately after successful upload
- `WaveformView`: live audio level visualization using `AVAudioRecorder.averagePower(forChannel:)`
- `RecordButton`: animated mic button with pulse during recording
- `VoiceLogSheet`: modal sheet showing current task title → mic button → recording state with waveform → "Transcribing..." state → result flash → dismiss
- Haptic feedback on record start/stop
- Handle AVAudioSession interruptions gracefully (phone call during recording → stop and save what we have)

#### Agent 3B: Transcription Pipeline

**Files:** `TranscriptionService.swift`, `VoiceCommandExecutor.swift`

**Scope:**
- Audio file → base64 encoding → call `transcribe` Edge Function via `supabase.functions.invoke`
- Handle response: `{ transcript, logEntry }` — the `transcribe` function returns only the raw transcript and log entry. Claude analysis runs server-side and writes results directly to the database (substep completions, new substeps, cleaned_text). The iOS app detects these changes via Realtime subscriptions, NOT from the transcribe response.
- `VoiceCommandExecutor`: service that receives the `actions[]` array from the `voice-command` Edge Function and dispatches mutations across repositories. Injected into `VoiceLogViewModel`. Does NOT depend on any specific ViewModel — coordinates through repository layer only.
- Voice command support: call `voice-command` Edge Function, execute returned actions via `VoiceCommandExecutor`
- Error handling: network failure → retry option; transcription failure → show error in sheet with "Try Again" button; timeout after 30s

#### Agent 3C: Session Management (sequential — after 3A + 3B)

**Files:** `SessionHeartbeat.swift`, `SharedDefaults.swift` (extend with `SharedTaskState`)

**Scope:**
- Session heartbeat: timer fires every 15s while app is foregrounded, updates `sessions.last_heartbeat_at` via Supabase
- `scenePhase` observation: pause heartbeat on `.inactive`/`.background`, resume on `.active`
- **Session recovery on foreground:** When `scenePhase` returns to `.active`, fetch current session from Supabase. If the pg_cron sweeper closed it (heartbeat stale > 60s), auto-start a new session with a toast ("Session restarted — you were away for X minutes")
- Write `SharedTaskState` (task title, session start time, substep counts, group color) to App Group UserDefaults on every state change. Call `WidgetCenter.shared.reloadTimelines(ofKind:)` after each write.
- Persist `currentTaskId` to App Group UserDefaults (read on app launch to restore state, read by widgets and intents)
- Start/end Live Activities when sessions start/end (wiring prep for Phase 4A)

#### Integration 3 (sequential, single agent — FIRST END-TO-END VOICE MILESTONE)

1. Wire `AudioService` into `VoiceLogViewModel`
2. Wire `TranscriptionService` into `VoiceLogViewModel`
3. Wire voice input into `NewTaskSheet` (enable the mic button placeholder from Phase 2C)
4. Wire session lifecycle into `TaskDetailViewModel` (start/end session buttons trigger heartbeat)
5. Verify `SharedDefaults` is being written on session start/end and task switch
6. **Test full flow:** open app → select task → tap mic → record → stop → "Transcribing..." → transcript appears in log timeline → substep changes arrive via Realtime within seconds
7. **Test session recovery:** background app for > 60s → foreground → toast shows "Session restarted"
8. **Test offline audio queue:** enable airplane mode → record → queue indicator shown → disable airplane → queued recording uploads

---

### Phase 4: Native Features (2 parallel agents)

#### Agent 4A: Widgets + Live Activities

**Files:** `FocusWidgetBundle.swift`, `CurrentTaskWidget.swift`, `QuickLogWidget.swift`, `FocusLiveActivity.swift`, `ActivityAttributes.swift`, `SharedDefaults.swift`

**Scope:**
- **Current Task Widget (small):** Task name + live timer via `Text(date, style: .timer)` + group color accent
- **Current Task Widget (medium):** Task name + timer + substep progress bar + last log entry
- **Quick Log Widget (medium):** Same as above + interactive "Log Update" button (triggers `LogVoiceUpdateIntent`)
- **Lock Screen Widget (circular):** Task timer
- **Lock Screen Widget (rectangular):** Task name + timer
- **Live Activity:** Wire into session lifecycle from Phase 3C — start activity when session begins, update on substep changes, end when session ends
  - Dynamic Island compact: task name (leading) + timer (trailing)
  - Dynamic Island expanded: task name, substep progress, "Log Update" button (using `LiveActivityIntent` protocol)
  - Lock Screen: task name, timer, substep count
  - Handle 8-hour max gracefully (re-create activity if session exceeds limit)
- **Data flow:** Phase 3C already writes `SharedTaskState` to App Group UserDefaults. Widgets read via `TimelineProvider`. Call `WidgetCenter.shared.reloadTimelines(ofKind:)` after every shared state write.
- Feature-gate Live Activities behind `ActivityAuthorizationInfo().areActivitiesEnabled`

#### Agent 4B: App Intents + Siri + Action Button

**Files:** `LogUpdateIntent.swift`, `StartSessionIntent.swift`, `QuickStatusIntent.swift`, `NewTaskIntent.swift`, `FocusShortcuts.swift`

**Scope:**
- `LogVoiceUpdateIntent`: Opens app to voice recording sheet. Action Button primary action.
- `StartSessionIntent`: Takes task name parameter (from Siri speech), finds matching task, starts session. Opens app.
- `QuickStatusIntent`: Returns current task name + elapsed time via Siri dialog (no app open). Reads from App Group UserDefaults.
- `NewTaskIntent`: Opens app to new task sheet. Can take title parameter from Siri.
- `FocusShortcuts`: Registers all intents with Siri phrases. Makes them discoverable in Shortcuts app, Spotlight, and Action Button settings.
- `QuickStatusIntent`: conforms to `ProvidesDialog`, `openAppWhenRun = false`. Handles empty App Group state: "No current task. Open Focus to get started."
- Deep link handling already wired in Phase 0's `FocusApp.swift` via `onOpenURL` — validate all parameters (UUID format for task IDs, let RLS handle ownership)

#### Integration 4 (sequential, single agent)

1. Wire Live Activity start/end to session lifecycle events from Phase 3C
2. Wire `SharedDefaults` writes to trigger `WidgetCenter.reloadTimelines(ofKind:)`
3. Test: start session → Dynamic Island appears → log voice update → substep count updates in Island → end session → Island dismisses
4. Test: Action Button press → app opens to voice recording sheet
5. Test: "Hey Siri, what am I working on in Focus?" → Siri responds inline with task name
6. Test: Widget shows current task + live timer; switch tasks → widget updates on next refresh

---

### Phase 5: Reports + Settings (single agent)

**Files:** `ReportsView.swift`, `ReportsViewModel.swift`, `ReportService.swift`, `SettingsView.swift`, `SettingsViewModel.swift`

**Scope:**
- Reports page: date preset picker (today, yesterday, this week, last week, this month), group filter, call `report-summary` Edge Function, display prose summary + task list with durations
- Settings page: theme toggle (dark/light), notification preferences, account info, logout
- Optional: biometric lock (Face ID/Touch ID) — configurable timeout before requiring re-auth after backgrounding

---

### Phase 6: Polish + QA (single agent)

**Scope:**
- Navigation transitions and animations (matched geometry for task selection)
- Haptic feedback on all interactive elements
- Pull-to-refresh animations
- Loading skeleton states
- Error states for all failure modes (network, transcription, Edge Function timeout)
- VoiceOver accessibility (labels, hints, traits on all interactive elements)
- Dynamic Type support
- Landscape support for iPad (optional)
- App icon (1024x1024 for App Store) and launch screen
- Comprehensive unit tests (80%+ coverage on ViewModels and Repositories)
- UI tests for critical flows (auth, create task, voice log, complete task)
- Audio interruption handling tests (simulate phone call during recording)
- TestFlight beta distribution

### Phase 7: App Store Preparation

**Scope:**
- App Store screenshots (6.5" and 5.5" iPhone sizes minimum)
- App description, keywords, category selection
- Privacy policy URL (required)
- App Review information and notes (explain microphone usage, Live Activities, Action Button)
- Export compliance declaration
- Age rating questionnaire
- Crash reporting integration (Apple's built-in or TelemetryDeck) — instrument audio recording, Edge Function calls, and auth flows
- CI/CD setup (Xcode Cloud or GitHub Actions for automated builds + TestFlight upload)
- Submit for review

---

## Platform Constraints

| Constraint | Impact | Mitigation |
|-----------|--------|------------|
| Microphone requires foreground | Action Button must open app before recording | `openAppWhenRun: true` on intents |
| Live Activity 4KB content limit | Cannot push full log entries into Dynamic Island | Only send task title + timer + substep counts (no transcript text) |
| Live Activity 8-hour Dynamic Island max | Sessions >8h lose Dynamic Island presence | Toast explaining limitation; re-create activity if needed |
| Live Activity update throttling (iOS 18+) | 5-15 second minimum interval | `Text(date, style: .timer)` for live timer; accept throttled substep updates |
| App killed = Live Activity updates stop | `Activity.update()` requires process alive | Post-MVP: APNs push-based updates as fallback |
| Widget timeline refresh (~40-70/day) | Widget data may be slightly stale | `Text(date, style: .timer)` is always live; explicit `reloadTimelines` on state change |
| Lock Screen widget buttons inactive until unlock | User must unlock to tap interactive buttons | Design widget to be informational without interaction |
| No background Supabase Realtime | Subscriptions pause when backgrounded | Re-subscribe on `scenePhase == .active`; serve from local cache |
| Edge Function 6MB body limit | Max ~5 min recording at 64kbps AAC | Hard stop at 5 minutes in `AudioService` with countdown warning |
| pg_cron sweeps sessions after 60s stale heartbeat | Backgrounding for >60s kills session | Auto-restart session on foreground with toast |
| `currentTaskId` is device-local | Does not sync across web/Electron/iOS | Document as known limitation; each platform has its own "current task" |
| Push notifications not in MVP | No way to notify user when app is backgrounded | Acknowledged as post-MVP item |

---

## File Ownership per Phase

Prevents merge conflicts for parallel agents:

```
Phase 0 (single agent):
  Creates ALL scaffold files. Frozen after Phase 0 except via integration steps:
    FocusApp.swift, FocusNavigationManager.swift, SupabaseService.swift (base),
    SupabaseService+Auth.swift (empty), SupabaseService+Realtime.swift (empty),
    RealtimeManager.swift, SharedDefaults.swift, all Models/*, Tokens.swift, Theme.swift

Phase 1 (parallel):
  1A owns: AuthViewModel, LoginView, RegisterView, SupabaseService+Auth.swift
  1B owns: All Repository files, SupabaseService+Realtime.swift, RealtimeManager.swift
  Neither touches: SupabaseService.swift (base), FocusApp.swift

Phase 2 (parallel):
  2A owns: DashboardView, DashboardViewModel, TaskListView, TaskRowView, GroupPicker, EmptyStateView
  2B owns: TaskDetailView, TaskDetailViewModel, SubStepListView, LogTimelineView, SessionSummaryView, TimerDisplay
  2C owns: NewTaskSheet, NewTaskViewModel, SubStepInputView

Phase 3 (3A + 3B parallel, then 3C sequential):
  3A owns: AudioService, VoiceLogSheet, VoiceLogViewModel, WaveformView, RecordButton
  3B owns: TranscriptionService, VoiceCommandExecutor
  3C owns: SessionHeartbeat, SharedDefaults (extend with SharedTaskState)
  Nobody touches: TaskDetailViewModel (wired in Integration 3)

Phase 4 (parallel):
  4A owns: FocusWidgetBundle, CurrentTaskWidget, QuickLogWidget, FocusLiveActivity, ActivityAttributes
  4B owns: All Intent files, FocusShortcuts

Integration steps own: FocusApp.swift modifications (additive changes only)
```

---

## Risk Mitigation

| Risk | Impact | Mitigation |
|------|--------|------------|
| `supabase-swift` Realtime reliability | Missed data updates | Pull-to-refresh fallback; re-subscribe on every foreground transition; SDK spike in Phase 0 |
| `supabase-swift` SDK bugs or gaps | Could block entire phases | Phase 0 SDK spike tests auth, PostgREST, Realtime, and Edge Functions before committing |
| App Group data sharing race conditions | Widget shows stale/corrupt data | Serialize `SharedTaskState` as single `Codable` JSON blob to one `UserDefaults` key (atomic write); read with fallback defaults |
| Audio recording permissions denied | Core feature blocked | Clear `NSMicrophoneUsageDescription`; graceful fallback to text-only input |
| Audio interruptions (phone call, Siri) | Recording stops unexpectedly | Handle `AVAudioSession.interruptionNotification`; save partial recording |
| Live Activity not available (older devices) | Feature missing | Feature-gate behind `ActivityAuthorizationInfo().areActivitiesEnabled`; graceful degradation |
| Edge Function cold starts | Slow transcription response | Show clear "Transcribing..." state; timeout after 30s with retry option |
| Offline audio files pile up | Storage pressure | Queue limit: max 50 recordings, 200MB total, 7-day max age; auto-upload on connectivity |
| Edge Function mimeType bug | All iOS transcriptions fail | Fix prerequisite: add `m4a` check to all 3 audio Edge Functions before starting iOS dev |
| Widget extension debugging difficulty | 2-3x development time for Phase 4A | Build widget UI in standalone SwiftUI previews first; accept that widget work takes longer |
| Apple App Store review rejection | 1-2 week delay per cycle | Read HIG for Live Activities; include clear mic usage description; no unjustified background audio claims |
| Memory pressure (recording + Realtime) | App termination by OS | Profile in Phase 3; consider pausing Realtime during active recording on older devices |
| `FocusNavigationManager` not defined | Phase 4B intents reference it | Created in Phase 0 scaffold as `@Observable` singleton |

---

## Estimated Timeline (solo developer)

| Phase | Duration | Cumulative | Notes |
|-------|----------|------------|-------|
| Prerequisite: Edge Function fix | 1 day | 1 day | mimeType fix in 3 files + deploy |
| Phase 0: Scaffold + SDK spike | 3-5 days | 6 days | Code signing and entitlements can eat a day |
| Phase 1: Auth + Repositories + Integration 1 | 1.5 weeks | 16 days | Sign in with Apple requires Apple Developer entitlements |
| Phase 2: Core UI + Integration 2 | 1.5 weeks | 26 days | |
| Phase 3: Voice + Audio + Sessions + Integration 3 | 2 weeks | 40 days | Audio interruption handling, session recovery have edge cases |
| Phase 4: Native Features + Integration 4 | 2.5 weeks | 57 days | **Most likely to blow up** — widget extensions run in separate processes with 30MB memory limit, debugging is hard |
| Phase 5: Reports + Settings | 1 week | 64 days | |
| Phase 6: Polish + QA | 2 weeks | 78 days | VoiceOver testing, Dynamic Type, accessibility |
| Phase 7: App Store Preparation | 1 week | 85 days | Screenshots, privacy policy, review submission |
| **Total** | **~12-15 weeks** | | |

With Claude Code building each phase, actual wall time would be compressed — each phase can be completed in 1-3 sessions. Phase 4 (widgets, Live Activities, Siri) is the highest-risk phase and should be budgeted generously.

---

## Success Criteria

Before shipping v1.0:

### Core Features
- [ ] Auth: Login, register, Sign in with Apple, session persistence, logout
- [ ] Tasks: Create (typed + voice), view, edit title, complete, reopen, delete
- [ ] Groups: Create, rename, delete, filter tasks by group
- [ ] Substeps: Add, edit, complete, reorder, delete, auto-complete from Claude (via Realtime)
- [ ] Sessions: Start, heartbeat, end, auto-sweep recovery on foreground, display duration
- [ ] Voice logging: Record → transcribe → Claude analysis arrives via Realtime → substep updates appear
- [ ] Log timeline: Chronological display, session grouping, session summaries
- [ ] Reports: Date range, group filter, AI-generated summary

### Native Features
- [ ] Action Button: One press opens voice recording (iPhone 15 Pro+, all iPhone 16)
- [ ] Widgets: Home screen + lock screen showing current task + live timer
- [ ] Live Activities: Dynamic Island + lock screen during active sessions (with 8h limit handling)
- [ ] Siri Shortcuts: "Log an update", "What am I working on?" (inline response), "Start a new task"

### Cross-Platform
- [ ] Realtime: Changes from web/Electron appear in iOS within seconds
- [ ] Realtime reverse: Changes from iOS appear in web within seconds
- [ ] Edge Functions: All 4 endpoints called successfully with `audio/mp4` mimeType

### Offline + Error Handling
- [ ] Offline: Cached data shown when network unavailable (not empty screens)
- [ ] Audio queue: Recordings queue locally when offline, upload on connectivity return
- [ ] Session recovery: App backgrounded >60s → foreground → session auto-restarts with toast
- [ ] Edge Function timeout: 30s timeout with "Try Again" option
- [ ] Audio interruption: Phone call during recording → recording stops gracefully, partial audio preserved

### Quality
- [ ] Design: All colors from `Tokens.swift` used consistently — no hardcoded colors outside design system
- [ ] Performance: App cold launch < 2s on iPhone 13+, recording starts < 500ms
- [ ] Accessibility: VoiceOver support on all interactive elements, Dynamic Type
- [ ] Memory: App uses < 100MB RAM during active recording with Realtime subscription
- [ ] Test coverage: 80%+ on ViewModels and Repositories
- [ ] Widget data freshness: Task name updates within 1 minute of change (via `reloadTimelines`)
- [ ] All entitlements configured: App Groups, Siri, Push Notifications
- [ ] All Info.plist keys present: `NSMicrophoneUsageDescription`, `NSSupportsLiveActivities`

### Post-MVP (documented limitations)
- [ ] `currentTaskId` is device-local — does not sync across platforms
- [ ] Push notifications not implemented — no background notifications
- [ ] Live Activity APNs fallback not implemented — updates stop if app is killed
- [ ] Full offline sync (PowerSync) deferred to v1.1
