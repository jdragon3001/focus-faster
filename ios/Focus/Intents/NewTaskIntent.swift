import AppIntents

struct NewTaskIntent: AppIntent {
    nonisolated(unsafe) static var title: LocalizedStringResource = "Create New Task"
    nonisolated(unsafe) static var description = IntentDescription("Create a new task in Focus")
    nonisolated(unsafe) static var openAppWhenRun: Bool = true

    @Parameter(title: "Task Title")
    var title: String?

    @MainActor
    func perform() async throws -> some IntentResult {
        FocusNavigationManager.shared.openNewTask(title: title)
        return .result()
    }
}
