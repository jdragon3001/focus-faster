import AppIntents

struct FocusShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: LogUpdateIntent(),
            phrases: [
                "Log an update in \(.applicationName)",
                "Record a voice log in \(.applicationName)"
            ],
            shortTitle: "Log Update",
            systemImageName: "mic.fill"
        )
        AppShortcut(
            intent: StartSessionIntent(),
            phrases: [
                "Start working in \(.applicationName)",
                "Begin a session in \(.applicationName)"
            ],
            shortTitle: "Start Working",
            systemImageName: "play.fill"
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
