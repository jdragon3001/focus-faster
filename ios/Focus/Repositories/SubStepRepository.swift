import Foundation
import Supabase

protocol SubStepRepositoryProtocol: Sendable {
    func fetchSubSteps(taskId: UUID) async throws -> [SubStep]
    func createSubStep(taskId: UUID, text: String, sortOrder: Int) async throws -> SubStep
    func updateSubStep(id: UUID, text: String?, completed: Bool?) async throws -> SubStep
    func deleteSubStep(id: UUID) async throws
    func reorderSubStep(id: UUID, newSortOrder: Int) async throws
}

final class SubStepRepository: SubStepRepositoryProtocol, @unchecked Sendable {
    static let shared = SubStepRepository()
    private let supabase = SupabaseService.shared
    private init() {}

    private var client: SupabaseClient { supabase.client }

    func fetchSubSteps(taskId: UUID) async throws -> [SubStep] {
        let substeps: [SubStep] = try await client.from("substeps")
            .select()
            .eq("task_id", value: taskId)
            .order("sort_order", ascending: true)
            .execute()
            .value

        return substeps
    }

    func createSubStep(taskId: UUID, text: String, sortOrder: Int) async throws -> SubStep {
        let session = try await client.auth.session
        let userId = session.user.id

        let payload: [String: AnyJSON] = [
            "user_id": .string(userId.uuidString),
            "task_id": .string(taskId.uuidString),
            "text": .string(text),
            "sort_order": .integer(sortOrder),
        ]

        let substep: SubStep = try await client.from("substeps")
            .insert(payload)
            .select()
            .single()
            .execute()
            .value

        return substep
    }

    func updateSubStep(
        id: UUID,
        text: String? = nil,
        completed: Bool? = nil
    ) async throws -> SubStep {
        var updates: [String: AnyJSON] = [:]

        if let text {
            updates["text"] = .string(text)
        }
        if let completed {
            updates["completed"] = .bool(completed)
            if completed {
                let now = formatISO8601(Date())
                updates["completed_at"] = .string(now)
            } else {
                updates["completed_at"] = .null
            }
        }

        let updated: SubStep = try await client.from("substeps")
            .update(updates)
            .eq("id", value: id)
            .select()
            .single()
            .execute()
            .value

        return updated
    }

    func deleteSubStep(id: UUID) async throws {
        try await client.from("substeps")
            .delete()
            .eq("id", value: id)
            .execute()
    }

    func reorderSubStep(id: UUID, newSortOrder: Int) async throws {
        let updates: [String: AnyJSON] = [
            "sort_order": .integer(newSortOrder),
        ]

        try await client.from("substeps")
            .update(updates)
            .eq("id", value: id)
            .execute()
    }
}

// MARK: - ISO8601 Formatting

private func formatISO8601(_ date: Date) -> String {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter.string(from: date)
}
