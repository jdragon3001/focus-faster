import AppIntents

struct LogUpdateIntent: AppIntent {
    nonisolated(unsafe) static var title: LocalizedStringResource = "Log Voice Update"
    nonisolated(unsafe) static var description = IntentDescription("Record a voice update for your current task in Focus")
    nonisolated(unsafe) static var openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        FocusNavigationManager.shared.openVoiceLog()
        return .result()
    }
}
