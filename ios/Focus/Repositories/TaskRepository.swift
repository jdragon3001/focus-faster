import Foundation
import Supabase

protocol TaskRepositoryProtocol: Sendable {
    func fetchTasks(groupId: UUID?, activeOnly: Bool?) async throws -> [FocusTask]
    func fetchTask(id: UUID) async throws -> FocusTask?
    func createTask(title: String, groupId: UUID, description: String?) async throws -> FocusTask
    func updateTask(id: UUID, title: String?, endedAt: Date?, groupId: UUID?) async throws -> FocusTask
    func deleteTask(id: UUID) async throws
    func searchTasks(query: String) async throws -> [FocusTask]
}

final class TaskRepository: TaskRepositoryProtocol, @unchecked Sendable {
    static let shared = TaskRepository()
    private let supabase = SupabaseService.shared
    private init() {}

    private var client: SupabaseClient { supabase.client }

    func fetchTasks(groupId: UUID? = nil, activeOnly: Bool? = nil) async throws -> [FocusTask] {
        var query = client.from("tasks")
            .select()

        if let activeOnly {
            if activeOnly {
                query = query.is("ended_at", value: nil)
            } else {
                query = query.not("ended_at", operator: .is, value: AnyJSON.null)
            }
        }

        if let groupId {
            query = query.eq("group_id", value: groupId)
        }

        let tasks: [FocusTask] = try await query
            .order("created_at", ascending: false)
            .execute()
            .value

        return tasks
    }

    func fetchTask(id: UUID) async throws -> FocusTask? {
        let tasks: [FocusTask] = try await client.from("tasks")
            .select()
            .eq("id", value: id)
            .limit(1)
            .execute()
            .value

        return tasks.first
    }

    func createTask(title: String, groupId: UUID, description: String? = nil) async throws -> FocusTask {
        let session = try await client.auth.session
        let userId = session.user.id

        var payload: [String: AnyJSON] = [
            "title": .string(title),
            "group_id": .string(groupId.uuidString),
            "user_id": .string(userId.uuidString),
        ]
        if let description {
            payload["description"] = .string(description)
        }

        let task: FocusTask = try await client.from("tasks")
            .insert(payload)
            .select()
            .single()
            .execute()
            .value

        return task
    }

    func updateTask(
        id: UUID,
        title: String? = nil,
        endedAt: Date? = nil,
        groupId: UUID? = nil
    ) async throws -> FocusTask {
        var updates: [String: AnyJSON] = [:]

        if let title {
            updates["title"] = .string(title)
        }
        if let endedAt {
            updates["ended_at"] = .string(formatISO8601(endedAt))
        }
        if let groupId {
            updates["group_id"] = .string(groupId.uuidString)
        }

        let updated: FocusTask = try await client.from("tasks")
            .update(updates)
            .eq("id", value: id)
            .select()
            .single()
            .execute()
            .value

        return updated
    }

    func deleteTask(id: UUID) async throws {
        try await client.from("tasks")
            .delete()
            .eq("id", value: id)
            .execute()
    }

    func searchTasks(query: String) async throws -> [FocusTask] {
        let pattern = "%\(query)%"

        // Run two typed queries instead of interpolating into .or() filter string
        async let titleMatches: [FocusTask] = client.from("tasks")
            .select()
            .ilike("title", pattern: pattern)
            .order("created_at", ascending: false)
            .execute()
            .value

        async let descMatches: [FocusTask] = client.from("tasks")
            .select()
            .ilike("description", pattern: pattern)
            .order("created_at", ascending: false)
            .execute()
            .value

        let (byTitle, byDesc) = try await (titleMatches, descMatches)

        // Merge and deduplicate, preserving title-match ordering first
        var seen = Set<UUID>()
        var results: [FocusTask] = []
        for task in byTitle + byDesc {
            if seen.insert(task.id).inserted {
                results.append(task)
            }
        }
        return results
    }
}

// MARK: - ISO8601 Formatting

private func formatISO8601(_ date: Date) -> String {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter.string(from: date)
}
