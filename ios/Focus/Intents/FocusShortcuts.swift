import AppIntents

struct FocusShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: GlobalVoiceIntent(),
            phrases: [
                "Talk to \(.applicationName)",
                "Voice command in \(.applicationName)",
                "Log an update in \(.applicationName)",
                "Start a new task in \(.applicationName)"
            ],
            shortTitle: "Voice Command",
            systemImageName: "mic.fill"
        )
    }
}
