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
    var showDeleteAccountConfirmation = false
    var isDeletingAccount = false
    /// Typed-confirmation guard: account deletion is irreversible, so a single
    /// tap is not enough.
    var deleteAccountConfirmationText = ""
    var canConfirmAccountDeletion: Bool {
        deleteAccountConfirmationText.trimmingCharacters(in: .whitespaces).uppercased() == "DELETE"
    }

    // Group management
    var groups: [FocusGroup] = []
    var editingGroupId: UUID?
    var editingGroupName: String = ""
    var newGroupName: String = ""
    var showDeleteGroupConfirmation = false
    var pendingDeleteGroupId: UUID?
    var pendingDeleteGroupTaskCount: Int = 0
    var pendingDeleteGroupLogCount: Int = 0

    private let supabase = SupabaseService.shared
    private let groupRepo: GroupRepositoryProtocol
    private let taskRepo = TaskRepository.shared

    init(groupRepo: GroupRepositoryProtocol = GroupRepository.shared) {
        self.groupRepo = groupRepo
    }

    /// Last-known full settings blob, so saving this app's keys doesn't drop
    /// keys written by another surface.
    private var rawSettings: JSONObject = [:]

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

    /// Permanently deletes the account and everything in it.
    func deleteAccount() async {
        // Re-checked here because `.disabled` on an alert button doesn't always
        // track the TextField binding reliably.
        guard canConfirmAccountDeletion else {
            errorMessage = "Type DELETE to confirm account deletion."
            deleteAccountConfirmationText = ""
            return
        }
        isDeletingAccount = true
        do {
            try await supabase.deleteAccount()
        } catch {
            errorMessage = error.localizedDescription
        }
        isDeletingAccount = false
        deleteAccountConfirmationText = ""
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
            let group = try await groupRepo.createGroup(name: name, color: nil)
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
            let updated = try await groupRepo.updateGroup(id: id, name: name, color: nil)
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

        // Both counts: deleting a group cascades into its tasks and their voice
        // log entries, and the log entries are the part that cannot be recreated.
        do {
            let impact = try await groupRepo.deleteImpact(groupId: id)
            pendingDeleteGroupTaskCount = impact.tasks
            pendingDeleteGroupLogCount = impact.logs
        } catch {
            // Never open the confirmation on a failed count. Zeroes render as
            // "This group is empty. It will be permanently deleted." — which
            // invites a one-tap cascade delete of tasks and voice recordings
            // that cannot be recovered, on the say-so of a dropped request.
            pendingDeleteGroupId = nil
            errorMessage = error.localizedDescription
            return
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

            let rows: [UserSettingsRow] = try await supabase.client
                .from("user_settings")
                .select("settings")
                .eq("user_id", value: userId)
                .limit(1)
                .execute()
                .value

            let blob = rows.first?.settings ?? [:]
            rawSettings = blob

            let userSettings = UserSettings(blob: blob)
            theme = userSettings.theme
            taskCompletionBehavior = userSettings.taskCompletionBehavior
            await MainActor.run {
                if let mode = AppearanceMode(rawValue: userSettings.theme) {
                    AppearanceManager.shared.mode = mode
                }
            }
        } catch {
            // Non-critical, use defaults
        }
    }

    private func saveUserSettings() async {
        do {
            guard let userId = supabase.currentUser?.id else { return }

            let settings = UserSettings(theme: theme, taskCompletionBehavior: taskCompletionBehavior)
            let blob = settings.merged(into: rawSettings)

            let payload: [String: AnyJSON] = [
                "user_id": .string(userId.uuidString),
                "settings": .object(blob),
            ]

            try await supabase.client
                .from("user_settings")
                .upsert(payload)
                .execute()

            rawSettings = blob
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
