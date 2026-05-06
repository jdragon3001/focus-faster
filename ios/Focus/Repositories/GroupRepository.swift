import Foundation
import Supabase

protocol GroupRepositoryProtocol: Sendable {
    func fetchGroups() async throws -> [FocusGroup]
    func createGroup(name: String, color: String?) async throws -> FocusGroup
    func updateGroup(id: UUID, name: String?, color: String?) async throws -> FocusGroup
    func deleteGroup(id: UUID) async throws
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

    func deleteGroup(id: UUID) async throws {
        try await client.from("groups")
            .delete()
            .eq("id", value: id)
            .execute()
    }
}
