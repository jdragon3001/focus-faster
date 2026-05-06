import Foundation
import Supabase

@Observable
@MainActor
final class DashboardViewModel {
    var tasks: [FocusTask] = []
    var groups: [FocusGroup] = []
    var selectedTaskId: UUID?
    var activeGroupId: UUID?
    var statusFilter: String = "active"
    var searchQuery: String = ""
    var isLoading = false
    var errorMessage: String?

    private(set) var currentTaskId: UUID? {
        didSet {
            SharedDefaults.shared.currentTaskId = currentTaskId?.uuidString
        }
    }

    private let taskRepo: TaskRepository
    private let groupRepo: GroupRepository
    nonisolated(unsafe) private let realtimeManager: RealtimeManager
    nonisolated(unsafe) private var taskHandlerId: UUID?
    nonisolated(unsafe) private var groupHandlerId: UUID?

    init(
        taskRepo: TaskRepository = .shared,
        groupRepo: GroupRepository = .shared,
        realtimeManager: RealtimeManager = .shared
    ) {
        self.taskRepo = taskRepo
        self.groupRepo = groupRepo
        self.realtimeManager = realtimeManager

        // Restore persisted currentTaskId
        if let stored = SharedDefaults.shared.currentTaskId {
            self.currentTaskId = UUID(uuidString: stored)
        }

        wireRealtimeCallbacks()
    }

    // MARK: - Computed

    var filteredTasks: [FocusTask] {
        guard !searchQuery.isEmpty else { return tasks }
        let query = searchQuery.lowercased()
        return tasks.filter { task in
            task.title.lowercased().contains(query)
                || (task.description?.lowercased().contains(query) ?? false)
        }
    }

    var activeTasks: [FocusTask] {
        filteredTasks.filter { $0.isActive }
    }

    var completedTasks: [FocusTask] {
        filteredTasks.filter { $0.isCompleted }
    }

    // MARK: - Data Loading

    func loadTasks() async {
        isLoading = true
        errorMessage = nil
        do {
            let status: String? = statusFilter == "all" ? nil : statusFilter
            tasks = try await taskRepo.fetchTasks(
                groupId: activeGroupId,
                status: status
            )
        } catch {
            errorMessage = error.localizedDescription
        }
        isLoading = false
    }

    func loadGroups() async {
        do {
            groups = try await groupRepo.fetchGroups()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func loadAll() async {
        async let tasksLoad: () = loadTasks()
        async let groupsLoad: () = loadGroups()
        _ = await (tasksLoad, groupsLoad)
    }

    // MARK: - Mutations

    func setCurrentTask(id: UUID?) {
        currentTaskId = id
        updateSharedTaskState()
    }

    func completeTask(id: UUID) async {
        if let idx = tasks.firstIndex(where: { $0.id == id }) {
            tasks.remove(at: idx)
        }
        if currentTaskId == id {
            currentTaskId = nil
            updateSharedTaskState()
        }

        do {
            _ = try await taskRepo.updateTask(
                id: id,
                status: "completed",
                endedAt: Date()
            )
            await loadTasks()
        } catch {
            errorMessage = error.localizedDescription
            await loadTasks()
        }
    }

    func deleteTask(id: UUID) async {
        tasks.removeAll { $0.id == id }
        if currentTaskId == id {
            currentTaskId = nil
            updateSharedTaskState()
        }
        if selectedTaskId == id {
            selectedTaskId = nil
        }

        do {
            try await taskRepo.deleteTask(id: id)
        } catch {
            errorMessage = error.localizedDescription
        }
        await loadTasks()
    }

    func setGroupFilter(_ groupId: UUID?) {
        activeGroupId = groupId
        Task { await loadTasks() }
    }

    func setStatusFilter(_ status: String) {
        statusFilter = status
        Task { await loadTasks() }
    }

    // MARK: - Realtime

    private func wireRealtimeCallbacks() {
        taskHandlerId = realtimeManager.addTaskChangeHandler { [weak self] _ in
            Task { @MainActor [weak self] in
                await self?.loadTasks()
            }
        }
        groupHandlerId = realtimeManager.addGroupChangeHandler { [weak self] _ in
            Task { @MainActor [weak self] in
                await self?.loadGroups()
            }
        }
    }

    private func unwireRealtimeCallbacks() {
        if let id = taskHandlerId {
            realtimeManager.removeTaskChangeHandler(id)
            taskHandlerId = nil
        }
        if let id = groupHandlerId {
            realtimeManager.removeGroupChangeHandler(id)
            groupHandlerId = nil
        }
    }

    nonisolated deinit {
        let mgr = realtimeManager
        let tId = taskHandlerId
        let gId = groupHandlerId
        if let id = tId { mgr.removeTaskChangeHandler(id) }
        if let id = gId { mgr.removeGroupChangeHandler(id) }
    }

    // MARK: - Shared State

    private func updateSharedTaskState() {
        guard let taskId = currentTaskId,
              let task = tasks.first(where: { $0.id == taskId })
        else {
            SharedDefaults.shared.sharedTaskState = .empty
            return
        }

        let group = groups.first { $0.id == task.groupId }
        SharedDefaults.shared.sharedTaskState = SharedTaskState(
            taskTitle: task.title,
            taskId: task.id.uuidString,
            groupColor: group?.color,
            sessionStartedAt: nil,
            substepsCompleted: 0,
            substepsTotal: 0
        )
    }

    // MARK: - Helpers

    func groupForTask(_ task: FocusTask) -> FocusGroup? {
        groups.first { $0.id == task.groupId }
    }

    func isCurrentTask(_ task: FocusTask) -> Bool {
        currentTaskId == task.id
    }
}
