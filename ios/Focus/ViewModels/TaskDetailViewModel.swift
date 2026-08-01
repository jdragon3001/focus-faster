import Foundation
import Supabase

@Observable
@MainActor
final class TaskDetailViewModel {
    var task: FocusTask?
    var group: FocusGroup?
    var allGroups: [FocusGroup] = []
    var subSteps: [SubStep] = []
    var logEntries: [LogEntry] = []
    var isLoading = false
    var errorMessage: String?
    var isEditingTitle = false
    var editingTitle: String = ""

    private let taskRepo: any TaskRepositoryProtocol
    private let subStepRepo: any SubStepRepositoryProtocol
    private let logEntryRepo: any LogEntryRepositoryProtocol
    private let groupRepo: any GroupRepositoryProtocol
    private let realtimeManager: RealtimeManager
    private var subStepHandlerId: UUID?
    private var logEntryHandlerId: UUID?

    init(
        taskRepo: any TaskRepositoryProtocol = TaskRepository.shared,
        subStepRepo: any SubStepRepositoryProtocol = SubStepRepository.shared,
        logEntryRepo: any LogEntryRepositoryProtocol = LogEntryRepository.shared,
        groupRepo: any GroupRepositoryProtocol = GroupRepository.shared,
        realtimeManager: RealtimeManager = .shared
    ) {
        self.taskRepo = taskRepo
        self.subStepRepo = subStepRepo
        self.logEntryRepo = logEntryRepo
        self.groupRepo = groupRepo
        self.realtimeManager = realtimeManager
    }

    // MARK: - Computed

    var sortedSubSteps: [SubStep] {
        let incomplete = subSteps.filter { !$0.completed }.sorted { $0.sortOrder < $1.sortOrder }
        let completed = subSteps.filter { $0.completed }.sorted { $0.sortOrder < $1.sortOrder }
        return incomplete + completed
    }

    // MARK: - Loading

    private var didWireRealtime = false

    func loadTaskDetail(id: UUID) async {
        if !didWireRealtime {
            didWireRealtime = true
            wireRealtimeCallbacks()
        }
        isLoading = true
        errorMessage = nil

        do {
            async let taskFetch = taskRepo.fetchTask(id: id)
            async let subStepsFetch = subStepRepo.fetchSubSteps(taskId: id)
            async let logsFetch = logEntryRepo.fetchLogEntries(taskId: id)

            let (fetchedTask, fetchedSubSteps, fetchedLogs) =
                try await (taskFetch, subStepsFetch, logsFetch)

            task = fetchedTask
            subSteps = fetchedSubSteps
            logEntries = fetchedLogs
            editingTitle = fetchedTask?.title ?? ""

            allGroups = (try? await groupRepo.fetchGroups()) ?? []
            if let groupId = fetchedTask?.groupId {
                group = allGroups.first { $0.id == groupId }
            }

            updateSharedTaskState()
        } catch {
            errorMessage = error.localizedDescription
        }

        isLoading = false
    }

    // MARK: - Task Mutations

    func updateTitle(newTitle: String) async {
        guard let taskId = task?.id, !newTitle.isEmpty else { return }
        do {
            let updated = try await taskRepo.updateTask(
                id: taskId, title: newTitle, endedAt: nil, groupId: nil
            )
            task = updated
            editingTitle = updated.title
            isEditingTitle = false
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func changeGroup(to newGroupId: UUID) async {
        guard let taskId = task?.id else { return }
        do {
            let updated = try await taskRepo.updateTask(
                id: taskId, title: nil, endedAt: nil, groupId: newGroupId
            )
            task = updated
            group = allGroups.first { $0.id == newGroupId }
            updateSharedTaskState()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func completeTask() async {
        guard let taskId = task?.id else { return }
        do {
            // Check task completion behavior setting
            let behavior = await loadTaskCompletionBehavior()

            if behavior == "delete" {
                try await taskRepo.deleteTask(id: taskId)
                task = nil
            } else {
                let updated = try await taskRepo.updateTask(
                    id: taskId, title: nil, endedAt: Date(), groupId: nil
                )
                task = updated
            }
            updateSharedTaskState()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func loadTaskCompletionBehavior() async -> String {
        do {
            guard let userId = SupabaseService.shared.currentUser?.id else {
                return "completed"
            }
            let rows: [UserSettingsRow] = try await SupabaseService.shared.client
                .from("user_settings")
                .select("settings")
                .eq("user_id", value: userId)
                .limit(1)
                .execute()
                .value

            guard let blob = rows.first?.settings else { return "completed" }
            return UserSettings(blob: blob).taskCompletionBehavior
        } catch {
            return "completed"
        }
    }

    func reopenTask() async {
        guard let taskId = task?.id else { return }
        do {
            // Clear endedAt by setting it to a sentinel, then updating
            // Supabase requires explicit null — use raw update
            let updates: [String: AnyJSON] = [
                "ended_at": .null,
            ]
            let updated: FocusTask = try await SupabaseService.shared.client
                .from("tasks")
                .update(updates)
                .eq("id", value: taskId)
                .select()
                .single()
                .execute()
                .value
            task = updated
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    // MARK: - SubStep Mutations

    func toggleSubStep(id: UUID) async {
        guard let step = subSteps.first(where: { $0.id == id }) else { return }
        do {
            let updated = try await subStepRepo.updateSubStep(
                id: id, text: nil, completed: !step.completed
            )
            if let idx = subSteps.firstIndex(where: { $0.id == id }) {
                subSteps[idx] = updated
            }
            updateSharedTaskState()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func addSubStep(text: String) async {
        guard let taskId = task?.id, !text.isEmpty else { return }
        let maxOrder = subSteps.map(\.sortOrder).max() ?? 0
        do {
            let step = try await subStepRepo.createSubStep(
                taskId: taskId,
                text: text,
                sortOrder: maxOrder + 1000
            )
            subSteps.append(step)
            updateSharedTaskState()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func deleteSubStep(id: UUID) async {
        do {
            try await subStepRepo.deleteSubStep(id: id)
            subSteps.removeAll { $0.id == id }
            updateSharedTaskState()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func reorderSubStep(id: UUID, newOrder: Int) async {
        do {
            try await subStepRepo.reorderSubStep(id: id, newSortOrder: newOrder)
            if let idx = subSteps.firstIndex(where: { $0.id == id }) {
                subSteps[idx] = SubStep(
                    id: subSteps[idx].id,
                    userId: subSteps[idx].userId,
                    taskId: subSteps[idx].taskId,
                    text: subSteps[idx].text,
                    completed: subSteps[idx].completed,
                    completedAt: subSteps[idx].completedAt,
                    sortOrder: newOrder,
                    createdAt: subSteps[idx].createdAt,
                    updatedAt: subSteps[idx].updatedAt
                )
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    // MARK: - Log Entry Mutations

    func createTextLogEntry(text: String) async {
        guard let taskId = task?.id else { return }

        do {
            let entry = try await logEntryRepo.createLogEntry(
                taskId: taskId,
                transcript: text
            )
            logEntries.append(entry)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func updateLogEntry(id: UUID, cleanedText: String) async {
        do {
            try await logEntryRepo.updateLogEntry(id: id, cleanedText: cleanedText)
            if let idx = logEntries.firstIndex(where: { $0.id == id }) {
                logEntries[idx].cleanedText = cleanedText
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func deleteLogEntry(id: UUID) async {
        do {
            try await logEntryRepo.deleteLogEntry(id: id)
            logEntries.removeAll { $0.id == id }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    // MARK: - Shared State

    private func updateSharedTaskState() {
        guard let task else {
            SharedDefaults.shared.sharedTaskState = .empty
            return
        }

        let completed = subSteps.filter(\.completed).count
        let total = subSteps.count

        SharedDefaults.shared.sharedTaskState = SharedTaskState(
            taskTitle: task.title,
            taskId: task.id.uuidString,
            groupColor: group?.color,
            substepsCompleted: completed,
            substepsTotal: total
        )

        // Update Live Activity with current substep state
        Task {
            await LiveActivityManager.shared.updateActivity(
                substepsCompleted: completed,
                substepsTotal: total
            )
        }
    }

    // MARK: - Realtime

    private func wireRealtimeCallbacks() {
        subStepHandlerId = realtimeManager.addSubStepChangeHandler { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let self, let taskId = self.task?.id else { return }
                do {
                    self.subSteps = try await self.subStepRepo.fetchSubSteps(taskId: taskId)
                } catch {}
            }
        }
        logEntryHandlerId = realtimeManager.addLogEntryChangeHandler { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let self, let taskId = self.task?.id else { return }
                do {
                    self.logEntries = try await self.logEntryRepo.fetchLogEntries(taskId: taskId)
                } catch {}
            }
        }
    }

    /// Called when the detail screen goes away.
    func releaseRealtime() {
        unwireRealtimeCallbacks()
    }

    private func unwireRealtimeCallbacks() {
        if let id = subStepHandlerId {
            realtimeManager.removeSubStepChangeHandler(id)
            subStepHandlerId = nil
        }
        if let id = logEntryHandlerId {
            realtimeManager.removeLogEntryChangeHandler(id)
            logEntryHandlerId = nil
        }
    }

}
