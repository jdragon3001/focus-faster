import AppIntents

struct QuickStatusIntent: AppIntent {
    nonisolated(unsafe) static var title: LocalizedStringResource = "Current Task Status"
    nonisolated(unsafe) static var description = IntentDescription("Check what you're currently working on in Focus")
    nonisolated(unsafe) static var openAppWhenRun: Bool = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let state = SharedDefaults.shared.sharedTaskState

        if state.taskTitle.isEmpty {
            return .result(dialog: "No current task. Open Focus to get started.")
        }

        let progress = state.substepsTotal > 0
            ? " (\(state.substepsCompleted) of \(state.substepsTotal) steps done)"
            : ""

        return .result(dialog: "You're working on \(state.taskTitle)\(progress).")
    }
}
