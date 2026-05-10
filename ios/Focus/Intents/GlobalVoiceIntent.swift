import AppIntents

struct GlobalVoiceIntent: AppIntent {
    nonisolated(unsafe) static var title: LocalizedStringResource = "Toggle Recording"
    nonisolated(unsafe) static var description = IntentDescription("Start a voice command recording in Focus")
    nonisolated(unsafe) static var openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        FocusNavigationManager.shared.startGlobalVoice()
        return .result()
    }
}
