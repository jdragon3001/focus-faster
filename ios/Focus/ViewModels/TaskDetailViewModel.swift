import Foundation
import Supabase

@Observable
@MainActor
final class TaskDetailViewModel {
    var task: FocusTask?
    var subSteps: [SubStep] = []
    var sessions: [FocusSession] = []
    var logEntries: [LogEntry] = []
    var activeSession: FocusSession?
    var isLoading = false
    var errorMessage: String?
    var isEditingTitle = false
    var editingTitle: String = ""

    private let taskRepo: TaskRepository
    private let sessionRepo: SessionRepository
    private let subStepRepo: SubStepRepository
    private let logEntryRepo: LogEntryRepository
    nonisolated(unsafe) private let realtimeManager: RealtimeManager
    nonisolated(unsafe) private var subStepHandlerId: UUID?
    nonisolated(unsafe) private var sessionHandlerId: UUID?
    nonisolated(unsafe) private var logEntryHandlerId: UUID?

    init(
        taskRepo: TaskRepository = .shared,
        sessionRepo: SessionRepository = .shared,
        subStepRepo: SubStepRepository = .shared,
        logEntryRepo: LogEntryRepository = .shared,
        realtimeManager: RealtimeManager = .shared
    ) {
        self.taskRepo = taskRepo
        self.sessionRepo = sessionRepo
        self.subStepRepo = subStepRepo
        self.logEntryRepo = logEntryRepo
        self.realtimeManager = realtimeManager

        wireRealtimeCallbacks()
    }

    // MARK: - Computed

    var totalDuration: TimeInterval {
        sessions.reduce(0) { total, session in
            let end = session.endedAt ?? Date()
            return total + end.timeIntervalSince(session.startedAt)
        }
    }

    var sessionDuration: TimeInterval {
        guard let active = activeSession else { return 0 }
        return Date().timeIntervalSince(active.startedAt)
    }

    var hasActiveSession: Bool {
        activeSession != nil
    }

    var sortedSubSteps: [SubStep] {
        let incomplete = subSteps.filter { !$0.completed }.sorted { $0.sortOrder < $1.sortOrder }
        let completed = subSteps.filter { $0.completed }.sorted { $0.sortOrder < $1.sortOrder }
        return incomplete + completed
    }

    /// Log entries grouped by session for timeline display
    var entriesBySession: [(session: FocusSession, entries: [LogEntry])] {
        sessions.map { session in
            let sessionEntries = logEntries
                .filter { $0.sessionId == session.id }
                .sorted { $0.createdAt < $1.createdAt }
            return (session: session, entries: sessionEntries)
        }
    }

    // MARK: - Loading

    func loadTaskDetail(id: UUID) async {
        isLoading = true
        errorMessage = nil

        do {
            async let taskFetch = taskRepo.fetchTask(id: id)
            async let sessionsFetch = sessionRepo.fetchSessions(taskId: id)
            async let subStepsFetch = subStepRepo.fetchSubSteps(taskId: id)
            async let logsFetch = logEntryRepo.fetchLogEntries(taskId: id)

            let (fetchedTask, fetchedSessions, fetchedSubSteps, fetchedLogs) =
                try await (taskFetch, sessionsFetch, subStepsFetch, logsFetch)

            task = fetchedTask
            sessions = fetchedSessions
            subSteps = fetchedSubSteps
            logEntries = fetchedLogs
            activeSession = fetchedSessions.first { $0.isOpen }
            editingTitle = fetchedTask?.title ?? ""

            // Auto-start session if task is active and no active session exists
            if fetchedTask?.isActive == true, activeSession == nil {
                await startSession()
            }

            // Start heartbeat if there is an active session
            if let active = activeSession {
                SessionHeartbeat.shared.start(sessionId: active.id, taskId: id)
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
            let updated = try await taskRepo.updateTask(id: taskId, title: newTitle)
            task = updated
            editingTitle = updated.title
            isEditingTitle = false
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func completeTask() async {
        guard let taskId = task?.id else { return }
        do {
            // End active session first
            if let active = activeSession {
                _ = try await sessionRepo.endSession(id: active.id)
                activeSession = nil
                SessionHeartbeat.shared.stop()
            }

            // Check task completion behavior setting
            let behavior = await loadTaskCompletionBehavior()

            if behavior == "delete" {
                try await taskRepo.deleteTask(id: taskId)
                task = nil
            } else {
                let updated = try await taskRepo.updateTask(
                    id: taskId,
                    status: "completed",
                    endedAt: Date()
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
            let settings: [UserSettings] = try await SupabaseService.shared.client
                .from("user_settings")
                .select()
                .eq("user_id", value: userId)
                .limit(1)
                .execute()
                .value

            return settings.first?.taskCompletionBehavior ?? "completed"
        } catch {
            return "completed"
        }
    }

    func reopenTask() async {
        guard let taskId = task?.id else { return }
        do {
            let updated = try await taskRepo.updateTask(id: taskId, status: "active")
            task = updated
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    // MARK: - Session Mutations

    func startSession() async {
        guard let taskId = task?.id else { return }
        do {
            let session = try await sessionRepo.startSession(taskId: taskId)
            activeSession = session
            sessions.append(session)
            SessionHeartbeat.shared.start(sessionId: session.id, taskId: taskId)
            updateSharedTaskState()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func endSession() async {
        guard let active = activeSession else { return }
        do {
            let ended = try await sessionRepo.endSession(id: active.id)
            activeSession = nil
            if let idx = sessions.firstIndex(where: { $0.id == ended.id }) {
                sessions[idx] = ended
            }
            SessionHeartbeat.shared.stop()
            updateSharedTaskState()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    // MARK: - SubStep Mutations

    func toggleSubStep(id: UUID) async {
        guard let step = subSteps.first(where: { $0.id == id }) else { return }
        do {
            let updated = try await subStepRepo.updateSubStep(
                id: id,
                completed: !step.completed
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

        // Ensure there is an active session
        if activeSession == nil {
            await startSession()
        }
        guard let sessionId = activeSession?.id else { return }

        do {
            let entry = try await logEntryRepo.createLogEntry(
                taskId: taskId,
                sessionId: sessionId,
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
        let sessionStart = activeSession?.startedAt

        SharedDefaults.shared.sharedTaskState = SharedTaskState(
            taskTitle: task.title,
            taskId: task.id.uuidString,
            groupColor: nil, // Group info not directly available here
            sessionStartedAt: sessionStart,
            substepsCompleted: completed,
            substepsTotal: total
        )

        // Update Live Activity with current substep state
        if let start = sessionStart {
            SessionHeartbeat.shared.updateActivityState(
                substepsCompleted: completed,
                substepsTotal: total,
                sessionStartedAt: start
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
        sessionHandlerId = realtimeManager.addSessionChangeHandler { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let self, let taskId = self.task?.id else { return }
                do {
                    self.sessions = try await self.sessionRepo.fetchSessions(taskId: taskId)
                    self.activeSession = self.sessions.first { $0.isOpen }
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

    private func unwireRealtimeCallbacks() {
        if let id = subStepHandlerId {
            realtimeManager.removeSubStepChangeHandler(id)
            subStepHandlerId = nil
        }
        if let id = sessionHandlerId {
            realtimeManager.removeSessionChangeHandler(id)
            sessionHandlerId = nil
        }
        if let id = logEntryHandlerId {
            realtimeManager.removeLogEntryChangeHandler(id)
            logEntryHandlerId = nil
        }
    }

    nonisolated deinit {
        // Capture IDs nonisolated before the instance is torn down.
        // These are plain value types so reading them here is safe.
        let mgr = realtimeManager
        let ssId = subStepHandlerId
        let sId = sessionHandlerId
        let leId = logEntryHandlerId
        if let id = ssId { mgr.removeSubStepChangeHandler(id) }
        if let id = sId { mgr.removeSessionChangeHandler(id) }
        if let id = leId { mgr.removeLogEntryChangeHandler(id) }
    }
}
