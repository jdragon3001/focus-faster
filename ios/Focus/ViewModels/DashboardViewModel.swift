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

    private let taskRepo: any TaskRepositoryProtocol
    private let groupRepo: any GroupRepositoryProtocol
    private let realtimeManager: RealtimeManager
    private var taskHandlerId: UUID?
    private var groupHandlerId: UUID?

    private var didSetup = false

    init(
        taskRepo: any TaskRepositoryProtocol = TaskRepository.shared,
        groupRepo: any GroupRepositoryProtocol = GroupRepository.shared,
        realtimeManager: RealtimeManager = .shared
    ) {
        self.taskRepo = taskRepo
        self.groupRepo = groupRepo
        self.realtimeManager = realtimeManager
    }

    func setup() {
        guard !didSetup else { return }
        didSetup = true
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
            let activeOnly: Bool? = statusFilter == "all" ? nil : (statusFilter == "active")
            tasks = try await taskRepo.fetchTasks(
                groupId: activeGroupId,
                activeOnly: activeOnly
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

    func selectTask(id: UUID?) {
        selectedTaskId = id
    }

    func completeTask(id: UUID) async {
        if let idx = tasks.firstIndex(where: { $0.id == id }) {
            tasks.remove(at: idx)
        }

        do {
            // nil means "leave unchanged"; the protocol requirement carries no
            // default arguments, so every parameter is passed explicitly.
            _ = try await taskRepo.updateTask(
                id: id,
                title: nil,
                endedAt: Date(),
                groupId: nil
            )
            await loadTasks()
        } catch {
            errorMessage = error.localizedDescription
            await loadTasks()
        }
    }

    func deleteTask(id: UUID) async {
        tasks.removeAll { $0.id == id }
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

    // MARK: - Helpers

    func groupForTask(_ task: FocusTask) -> FocusGroup? {
        groups.first { $0.id == task.groupId }
    }
}
