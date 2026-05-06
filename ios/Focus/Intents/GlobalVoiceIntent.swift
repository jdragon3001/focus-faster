import AppIntents

struct GlobalVoiceIntent: AppIntent {
    nonisolated(unsafe) static var title: LocalizedStringResource = "Voice Command"
    nonisolated(unsafe) static var description = IntentDescription("Talk to Focus — create tasks, log updates, complete work, and more")
    nonisolated(unsafe) static var openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        FocusNavigationManager.shared.startGlobalVoice()
        return .result()
    }
}
