import Foundation
import Supabase

protocol LogEntryRepositoryProtocol: Sendable {
    func fetchLogEntries(taskId: UUID) async throws -> [LogEntry]
    func fetchLogEntries(sessionId: UUID) async throws -> [LogEntry]
    func createLogEntry(taskId: UUID, sessionId: UUID, transcript: String) async throws -> LogEntry
    func updateLogEntry(id: UUID, cleanedText: String) async throws
    func deleteLogEntry(id: UUID) async throws
}

final class LogEntryRepository: LogEntryRepositoryProtocol, @unchecked Sendable {
    static let shared = LogEntryRepository()
    private let supabase = SupabaseService.shared
    private init() {}

    private var client: SupabaseClient { supabase.client }

    func fetchLogEntries(taskId: UUID) async throws -> [LogEntry] {
        let entries: [LogEntry] = try await client.from("log_entries")
            .select()
            .eq("task_id", value: taskId)
            .order("created_at", ascending: true)
            .execute()
            .value

        return entries
    }

    func fetchLogEntries(sessionId: UUID) async throws -> [LogEntry] {
        let entries: [LogEntry] = try await client.from("log_entries")
            .select()
            .eq("session_id", value: sessionId)
            .order("created_at", ascending: true)
            .execute()
            .value

        return entries
    }

    func createLogEntry(taskId: UUID, sessionId: UUID, transcript: String) async throws -> LogEntry {
        let session = try await client.auth.session
        let userId = session.user.id

        let payload: [String: AnyJSON] = [
            "user_id": .string(userId.uuidString),
            "task_id": .string(taskId.uuidString),
            "session_id": .string(sessionId.uuidString),
            "transcript": .string(transcript),
        ]

        let entry: LogEntry = try await client.from("log_entries")
            .insert(payload)
            .select()
            .single()
            .execute()
            .value

        return entry
    }

    func updateLogEntry(id: UUID, cleanedText: String) async throws {
        let updates: [String: AnyJSON] = [
            "cleaned_text": .string(cleanedText),
        ]

        try await client.from("log_entries")
            .update(updates)
            .eq("id", value: id)
            .execute()
    }

    func deleteLogEntry(id: UUID) async throws {
        try await client.from("log_entries")
            .delete()
            .eq("id", value: id)
            .execute()
    }
}
