import AppIntents

struct StartSessionIntent: AppIntent {
    nonisolated(unsafe) static var title: LocalizedStringResource = "Start Working"
    nonisolated(unsafe) static var description = IntentDescription("Start a work session on a task in Focus")
    nonisolated(unsafe) static var openAppWhenRun: Bool = true

    @Parameter(title: "Task Name")
    var taskName: String?

    @MainActor
    func perform() async throws -> some IntentResult {
        if let taskName {
            let tasks = try await TaskRepository.shared.fetchTasks(status: "active")
            if let match = tasks.first(where: { $0.title.localizedCaseInsensitiveContains(taskName) }) {
                SharedDefaults.shared.currentTaskId = match.id.uuidString
                FocusNavigationManager.shared.selectTask(match.id)
            }
        }
        FocusNavigationManager.shared.openVoiceLog()
        return .result()
    }
}
