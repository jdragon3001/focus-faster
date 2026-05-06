import Foundation
import Supabase

final class VoiceCommandExecutor: @unchecked Sendable {
    static let shared = VoiceCommandExecutor()

    private let taskRepo = TaskRepository.shared
    private let groupRepo = GroupRepository.shared
    private let logEntryRepo = LogEntryRepository.shared
    private let subStepRepo = SubStepRepository.shared
    private let sessionRepo = SessionRepository.shared

    private init() {}

    /// Execute an array of voice command actions against the repositories.
    /// Returns a summary string for each successfully executed action.
    func executeActions(_ actions: [VoiceCommandAction]) async throws -> [String] {
        var summaries: [String] = []

        for action in actions {
            let summary = try await executeAction(action)
            summaries.append(summary)
        }

        return summaries
    }

    // MARK: - Action Dispatch

    private func executeAction(_ action: VoiceCommandAction) async throws -> String {
        switch action.action {
        case "create_task":
            return try await handleCreateTask(action)
        case "complete_task":
            return try await handleCompleteTask(action)
        case "rename_task":
            return try await handleRenameTask(action)
        case "move_task":
            return try await handleMoveTask(action)
        case "switch_task":
            return handleSwitchTask(action)
        case "log_update":
            return try await handleLogUpdate(action)
        case "quick_complete":
            return try await handleQuickComplete(action)
        case "create_group":
            return try await handleCreateGroup(action)
        case "rename_group":
            return try await handleRenameGroup(action)
        case "reorder_group":
            return try await handleReorderGroup(action)
        case "delete_group":
            return try await handleDeleteGroup(action)
        default:
            return "Unknown action: \(action.action)"
        }
    }

    // MARK: - Task Actions

    private func handleCreateTask(_ action: VoiceCommandAction) async throws -> String {
        guard let title = action.title else {
            throw VoiceCommandError.missingField("title", action: "create_task")
        }

        let groupId = try await resolveGroupId(
            name: action.groupName,
            fallbackId: nil
        )

        let task = try await taskRepo.createTask(title: title, groupId: groupId, description: action.description)

        // Create substeps if provided
        if let substeps = action.substeps {
            for (index, text) in substeps.prefix(5).enumerated() {
                _ = try await subStepRepo.createSubStep(
                    taskId: task.id,
                    text: text,
                    sortOrder: (index + 1) * 1000
                )
            }
        }

        return "Created task \"\(title)\""
    }

    private func handleCompleteTask(_ action: VoiceCommandAction) async throws -> String {
        let taskId = try parseTaskId(action.taskId, action: "complete_task")

        let task = try await taskRepo.updateTask(
            id: taskId,
            status: "completed",
            endedAt: Date()
        )

        return "Completed task \"\(task.title)\""
    }

    private func handleRenameTask(_ action: VoiceCommandAction) async throws -> String {
        let taskId = try parseTaskId(action.taskId, action: "rename_task")

        guard let title = action.title else {
            throw VoiceCommandError.missingField("title", action: "rename_task")
        }

        let task = try await taskRepo.updateTask(id: taskId, title: title)

        return "Renamed task to \"\(task.title)\""
    }

    private func handleMoveTask(_ action: VoiceCommandAction) async throws -> String {
        let taskId = try parseTaskId(action.taskId, action: "move_task")

        let groupId = try await resolveGroupId(
            name: action.groupName,
            fallbackId: nil
        )

        // TaskRepository.updateTask doesn't support group_id directly,
        // so we update via Supabase client
        let client = SupabaseService.shared.client
        let updates: [String: AnyJSON] = [
            "group_id": .string(groupId.uuidString),
        ]

        try await client.from("tasks")
            .update(updates)
            .eq("id", value: taskId)
            .execute()

        return "Moved task to different group"
    }

    private func handleSwitchTask(_ action: VoiceCommandAction) -> String {
        let taskId = action.taskId.flatMap { UUID(uuidString: $0) }

        SharedDefaults.shared.currentTaskId = taskId?.uuidString

        return "Switched to task"
    }

    // MARK: - Log Actions

    private func handleLogUpdate(_ action: VoiceCommandAction) async throws -> String {
        let taskId = try parseTaskId(action.taskId, action: "log_update")

        guard let text = action.text else {
            throw VoiceCommandError.missingField("text", action: "log_update")
        }

        // Find the active session for this task, or create one
        let sessions = try await sessionRepo.fetchSessions(taskId: taskId)
        let activeSession = sessions.first(where: { $0.endedAt == nil })

        let sessionId: UUID
        if let existing = activeSession {
            sessionId = existing.id
        } else {
            let newSession = try await sessionRepo.startSession(taskId: taskId)
            sessionId = newSession.id
            await MainActor.run {
                SessionHeartbeat.shared.start(sessionId: newSession.id, taskId: taskId)
            }
        }

        _ = try await logEntryRepo.createLogEntry(
            taskId: taskId,
            sessionId: sessionId,
            transcript: text
        )

        return "Logged update to task"
    }

    private func handleQuickComplete(_ action: VoiceCommandAction) async throws -> String {
        guard let title = action.title else {
            throw VoiceCommandError.missingField("title", action: "quick_complete")
        }

        let groupId = try await resolveGroupId(
            name: action.groupName,
            fallbackId: nil
        )

        // Create the task
        let task = try await taskRepo.createTask(title: title, groupId: groupId)

        // Immediately complete it
        _ = try await taskRepo.updateTask(
            id: task.id,
            status: "completed",
            endedAt: Date()
        )

        return "Quick-completed \"\(title)\""
    }

    // MARK: - Group Actions

    private func handleCreateGroup(_ action: VoiceCommandAction) async throws -> String {
        guard let name = action.name else {
            throw VoiceCommandError.missingField("name", action: "create_group")
        }

        let group = try await groupRepo.createGroup(name: name, color: action.color)

        // Create tasks in this group if provided
        if let tasks = action.tasks {
            for taskTitle in tasks.prefix(10) {
                _ = try await taskRepo.createTask(title: taskTitle, groupId: group.id)
            }
        }

        return "Created group \"\(name)\""
    }

    private func handleRenameGroup(_ action: VoiceCommandAction) async throws -> String {
        guard let newName = action.newName else {
            throw VoiceCommandError.missingField("new_name", action: "rename_group")
        }

        let groupId = try await resolveGroupId(
            name: action.groupName,
            fallbackId: nil
        )

        _ = try await groupRepo.updateGroup(id: groupId, name: newName)

        return "Renamed group to \"\(newName)\""
    }

    private func handleReorderGroup(_ action: VoiceCommandAction) async throws -> String {
        guard let position = action.position else {
            throw VoiceCommandError.missingField("position", action: "reorder_group")
        }

        let groupId = try await resolveGroupId(
            name: action.groupName,
            fallbackId: nil
        )

        // Update sort_order to the requested position
        let client = SupabaseService.shared.client
        let updates: [String: AnyJSON] = [
            "sort_order": .integer(position),
        ]

        try await client.from("groups")
            .update(updates)
            .eq("id", value: groupId)
            .execute()

        return "Moved group to position \(position)"
    }

    private func handleDeleteGroup(_ action: VoiceCommandAction) async throws -> String {
        let groupId = try await resolveGroupId(
            name: action.groupName,
            fallbackId: nil
        )

        try await groupRepo.deleteGroup(id: groupId)

        return "Deleted group"
    }

    // MARK: - Helpers

    private func parseTaskId(_ taskIdString: String?, action: String) throws -> UUID {
        guard let taskIdString, let taskId = UUID(uuidString: taskIdString) else {
            throw VoiceCommandError.missingField("task_id", action: action)
        }
        return taskId
    }

    /// Resolve a group name to a UUID by fuzzy-matching against existing groups.
    /// Falls back to the default group if no name is provided.
    private func resolveGroupId(name: String?, fallbackId: UUID?) async throws -> UUID {
        let groups = try await groupRepo.fetchGroups()

        // If a name is given, fuzzy-match it
        if let name {
            let normalized = name.lowercased().trimmingCharacters(in: .whitespaces)

            // Exact match first
            if let exact = groups.first(where: { $0.name.lowercased().trimmingCharacters(in: .whitespaces) == normalized }) {
                return exact.id
            }

            // Partial match
            if let partial = groups.first(where: {
                $0.name.lowercased().contains(normalized) || normalized.contains($0.name.lowercased())
            }) {
                return partial.id
            }
        }

        // Use fallback if provided
        if let fallbackId {
            return fallbackId
        }

        // Fall back to the default group
        if let defaultGroup = groups.first(where: { $0.isDefault }) {
            return defaultGroup.id
        }

        // Last resort: first group
        if let firstGroup = groups.first {
            return firstGroup.id
        }

        throw VoiceCommandError.noGroupAvailable
    }
}

// MARK: - Errors

enum VoiceCommandError: LocalizedError {
    case missingField(String, action: String)
    case noGroupAvailable

    var errorDescription: String? {
        switch self {
        case .missingField(let field, let action):
            "Voice command \"\(action)\" is missing required field \"\(field)\"."
        case .noGroupAvailable:
            "No task group available. Please create a group first."
        }
    }
}
