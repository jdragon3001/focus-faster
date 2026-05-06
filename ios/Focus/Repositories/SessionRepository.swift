import Foundation
import Supabase

protocol SessionRepositoryProtocol: Sendable {
    func fetchSessions(taskId: UUID) async throws -> [FocusSession]
    func startSession(taskId: UUID) async throws -> FocusSession
    func endSession(id: UUID) async throws -> FocusSession
    func updateHeartbeat(id: UUID) async throws
}

final class SessionRepository: SessionRepositoryProtocol, @unchecked Sendable {
    static let shared = SessionRepository()
    private let supabase = SupabaseService.shared
    private init() {}

    private var client: SupabaseClient { supabase.client }

    func fetchSessions(taskId: UUID) async throws -> [FocusSession] {
        let sessions: [FocusSession] = try await client.from("sessions")
            .select()
            .eq("task_id", value: taskId)
            .order("started_at", ascending: true)
            .execute()
            .value

        return sessions
    }

    func startSession(taskId: UUID) async throws -> FocusSession {
        let session = try await client.auth.session
        let userId = session.user.id

        let now = formatISO8601(Date())

        let payload: [String: AnyJSON] = [
            "user_id": .string(userId.uuidString),
            "task_id": .string(taskId.uuidString),
            "started_at": .string(now),
            "last_heartbeat_at": .string(now),
        ]

        let newSession: FocusSession = try await client.from("sessions")
            .insert(payload)
            .select()
            .single()
            .execute()
            .value

        return newSession
    }

    func endSession(id: UUID) async throws -> FocusSession {
        let now = formatISO8601(Date())

        let updates: [String: AnyJSON] = [
            "ended_at": .string(now),
        ]

        let ended: FocusSession = try await client.from("sessions")
            .update(updates)
            .eq("id", value: id)
            .select()
            .single()
            .execute()
            .value

        return ended
    }

    func updateHeartbeat(id: UUID) async throws {
        let now = formatISO8601(Date())

        let updates: [String: AnyJSON] = [
            "last_heartbeat_at": .string(now),
        ]

        try await client.from("sessions")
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
