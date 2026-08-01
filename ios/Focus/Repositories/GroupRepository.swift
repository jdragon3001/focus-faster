import Foundation
import Supabase

protocol GroupRepositoryProtocol: Sendable {
    func fetchGroups() async throws -> [FocusGroup]
    func createGroup(name: String, color: String?) async throws -> FocusGroup
    func updateGroup(id: UUID, name: String?, color: String?) async throws -> FocusGroup
    func deleteGroup(id: UUID) async throws
    func deleteImpact(groupId: UUID) async throws -> (tasks: Int, logs: Int)
}

final class GroupRepository: GroupRepositoryProtocol, @unchecked Sendable {
    static let shared = GroupRepository()
    private let supabase = SupabaseService.shared
    private init() {}

    private var client: SupabaseClient { supabase.client }

    func fetchGroups() async throws -> [FocusGroup] {
        let groups: [FocusGroup] = try await client.from("groups")
            .select()
            .order("sort_order", ascending: true)
            .execute()
            .value

        return groups
    }

    func createGroup(name: String, color: String? = nil) async throws -> FocusGroup {
        let session = try await client.auth.session
        let userId = session.user.id

        // Fetch current groups to determine next sort_order
        let existing = try await fetchGroups()
        let maxOrder = existing.map(\.sortOrder).max() ?? 0

        var payload: [String: AnyJSON] = [
            "name": .string(name),
            "user_id": .string(userId.uuidString),
            "sort_order": .integer(maxOrder + 1),
        ]

        if let color {
            payload["color"] = .string(color)
        }

        let group: FocusGroup = try await client.from("groups")
            .insert(payload)
            .select()
            .single()
            .execute()
            .value

        return group
    }

    func updateGroup(id: UUID, name: String? = nil, color: String? = nil) async throws -> FocusGroup {
        var updates: [String: AnyJSON] = [:]

        if let name {
            updates["name"] = .string(name)
        }
        if let color {
            updates["color"] = .string(color)
        }

        let updated: FocusGroup = try await client.from("groups")
            .update(updates)
            .eq("id", value: id)
            .select()
            .single()
            .execute()
            .value

        return updated
    }

    /// Deleting a group deletes everything in it: the server FK on
    /// tasks.group_id is ON DELETE CASCADE, which carries on into sub-steps and
    /// log entries. Callers must confirm first — this destroys voice recordings
    /// and cannot be undone.
    func deleteGroup(id: UUID) async throws {
        try await client.from("groups")
            .delete()
            .eq("id", value: id)
            .execute()
    }

    /// What a group delete would destroy, for the confirmation alert.
    /// Counts only — head requests never transfer rows, and the log count joins
    /// server-side rather than round-tripping every task id back as an `in(...)`
    /// filter, which lives in the query string and blows the URL length limit on
    /// a large group (silently, as a 414).
    func deleteImpact(groupId: UUID) async throws -> (tasks: Int, logs: Int) {
        let taskCount = try await client.from("tasks")
            .select("id", head: true, count: .exact)
            .eq("group_id", value: groupId)
            .execute()
            .count ?? 0

        let logCount = try await client.from("log_entries")
            .select("id, tasks!inner(group_id)", head: true, count: .exact)
            .eq("tasks.group_id", value: groupId)
            .execute()
            .count ?? 0

        return (taskCount, logCount)
    }
}
