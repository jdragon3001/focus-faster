import SwiftUI

@Observable
final class FocusNavigationManager: @unchecked Sendable {
    static let shared = FocusNavigationManager()

    var showVoiceLog = false
    var showNewTask = false
    var showGlobalVoice = false
    var isIntentRecording = false
    var selectedTaskId: UUID?
    var pendingDeepLink: URL?
    var pendingNewTaskTitle: String?

    private init() {}

    @MainActor
    func openVoiceLog() {
        showVoiceLog = true
    }

    @MainActor
    func openNewTask(title: String? = nil) {
        pendingNewTaskTitle = title
        showNewTask = true
    }

    @MainActor
    func selectTask(_ id: UUID) {
        selectedTaskId = id
    }

    @MainActor
    func startGlobalVoice() {
        showGlobalVoice = true
    }

    @MainActor
    func handleDeepLink(_ url: URL) {
        guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return }

        switch components.host {
        case "voice-log":
            openVoiceLog()
        case "voice":
            startGlobalVoice()
        case "new-task":
            let title = components.queryItems?.first(where: { $0.name == "title" })?.value
            openNewTask(title: title)
        case "task":
            if let idString = components.queryItems?.first(where: { $0.name == "id" })?.value,
               let id = UUID(uuidString: idString) {
                selectTask(id)
            }
        default:
            break
        }
    }
}
