import SwiftUI

@MainActor
@Observable
final class FocusNavigationManager {
    static let shared = FocusNavigationManager()

    var showVoiceLog = false
    var showNewTask = false
    var showGlobalVoice = false
    var selectedTaskId: UUID?
    var pendingDeepLink: URL?
    var pendingNewTaskTitle: String?

    private init() {}

    func openVoiceLog() {
        showVoiceLog = true
    }

    func openNewTask(title: String? = nil) {
        pendingNewTaskTitle = title
        showNewTask = true
    }

    func selectTask(_ id: UUID) {
        selectedTaskId = id
    }

    func startGlobalVoice() {
        showGlobalVoice = true
    }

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
