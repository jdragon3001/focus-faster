import Foundation
import Supabase

@Observable
final class SettingsViewModel: @unchecked Sendable {
    var theme: String = "dark"
    var taskCompletionBehavior: String = "completed"
    var userEmail: String = ""
    var appVersion: String = ""
    var buildNumber: String = ""
    var isLoading = false
    var errorMessage: String?
    var showSignOutConfirmation = false

    // Group management
    var groups: [FocusGroup] = []
    var editingGroupId: UUID?
    var editingGroupName: String = ""
    var newGroupName: String = ""
    var showDeleteGroupConfirmation = false
    var pendingDeleteGroupId: UUID?
    var pendingDeleteGroupTaskCount: Int = 0

    private let supabase = SupabaseService.shared
    private let groupRepo = GroupRepository.shared
    private let taskRepo = TaskRepository.shared

    func loadSettings() {
        userEmail = supabase.currentUser?.email ?? "Unknown"
        appVersion = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0.0"
        buildNumber = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "1"

        Task {
            await loadUserSettings()
            await loadGroups()
        }
    }

    func signOut() async {
        isLoading = true
        do {
            try await supabase.signOut()
        } catch {
            errorMessage = error.localizedDescription
        }
        isLoading = false
    }

    // MARK: - Theme

    func saveTheme() async {
        await saveUserSettings()
    }

    // MARK: - Task Completion Behavior

    func setTaskCompletionBehavior(_ behavior: String) {
        taskCompletionBehavior = behavior
        Task {
            await saveUserSettings()
        }
    }

    // MARK: - Group Management

    func loadGroups() async {
        do {
            groups = try await groupRepo.fetchGroups()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func addGroup() async {
        let name = newGroupName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        do {
            let group = try await groupRepo.createGroup(name: name)
            groups.append(group)
            newGroupName = ""
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func renameGroup(id: UUID, newName: String) async {
        let name = newName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        do {
            let updated = try await groupRepo.updateGroup(id: id, name: name)
            if let idx = groups.firstIndex(where: { $0.id == id }) {
                groups[idx] = updated
            }
            editingGroupId = nil
            editingGroupName = ""
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func prepareDeleteGroup(id: UUID) async {
        pendingDeleteGroupId = id

        // Count tasks in this group
        do {
            let tasks = try await taskRepo.fetchTasks(groupId: id, activeOnly: nil)
            pendingDeleteGroupTaskCount = tasks.count
        } catch {
            pendingDeleteGroupTaskCount = 0
        }
        showDeleteGroupConfirmation = true
    }

    func confirmDeleteGroup() async {
        guard let groupId = pendingDeleteGroupId else { return }
        do {
            try await groupRepo.deleteGroup(id: groupId)
            groups.removeAll { $0.id == groupId }
        } catch {
            errorMessage = error.localizedDescription
        }
        pendingDeleteGroupId = nil
    }

    // MARK: - Private

    private func loadUserSettings() async {
        do {
            guard let userId = supabase.currentUser?.id else { return }

            let settings: [UserSettings] = try await supabase.client
                .from("user_settings")
                .select()
                .eq("user_id", value: userId)
                .limit(1)
                .execute()
                .value

            if let userSettings = settings.first {
                theme = userSettings.theme
                taskCompletionBehavior = userSettings.taskCompletionBehavior
                await MainActor.run {
                    if let mode = AppearanceMode(rawValue: userSettings.theme) {
                        AppearanceManager.shared.mode = mode
                    }
                }
            }
        } catch {
            // Non-critical, use defaults
        }
    }

    private func saveUserSettings() async {
        do {
            guard let userId = supabase.currentUser?.id else { return }

            let payload: [String: AnyJSON] = [
                "user_id": .string(userId.uuidString),
                "theme": .string(theme),
                "taskCompletionBehavior": .string(taskCompletionBehavior),
            ]

            try await supabase.client
                .from("user_settings")
                .upsert(payload)
                .execute()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
