import Foundation
import Supabase

final class TranscriptionService: @unchecked Sendable {
    static let shared = TranscriptionService()

    private let supabase = SupabaseService.shared

    private init() {}

    // MARK: - Request Bodies

    private struct TranscribeRequest: Encodable {
        let audio: String
        let mimeType: String
        let taskId: String
        let sessionId: String
    }

    private struct VoiceCommandRequest: Encodable {
        let audio: String
        let mimeType: String
        let currentTaskId: String?
        let currentGroupId: String?
        let intent: String?

        enum CodingKeys: String, CodingKey {
            case audio, mimeType, intent
            case currentTaskId = "current_task_id"
            case currentGroupId = "current_group_id"
        }
    }

    private struct NewTaskRequest: Encodable {
        let audio: String
        let mimeType: String
        let groupId: String?

        enum CodingKeys: String, CodingKey {
            case audio, mimeType
            case groupId = "group_id"
        }
    }

    // MARK: - Public API

    /// Transcribe audio and create a log entry for a task session.
    func transcribe(audioURL: URL, taskId: UUID, sessionId: UUID) async throws -> TranscribeResponse {
        let base64 = try loadAudioBase64(from: audioURL)

        let body = TranscribeRequest(
            audio: base64,
            mimeType: "audio/mp4",
            taskId: taskId.uuidString,
            sessionId: sessionId.uuidString
        )

        do {
            let response: TranscribeResponse = try await supabase.client.functions.invoke(
                "transcribe",
                options: .init(body: body)
            )
            return response
        } catch {
            throw mapEdgeFunctionError(error, functionName: "transcribe")
        }
    }

    /// Send audio to the voice-command Edge Function for intent parsing.
    func voiceCommand(
        audioURL: URL,
        currentTaskId: UUID?,
        currentGroupId: UUID?,
        intent: String?
    ) async throws -> VoiceCommandResponse {
        let base64 = try loadAudioBase64(from: audioURL)

        let body = VoiceCommandRequest(
            audio: base64,
            mimeType: "audio/mp4",
            currentTaskId: currentTaskId?.uuidString,
            currentGroupId: currentGroupId?.uuidString,
            intent: intent
        )

        do {
            let response: VoiceCommandResponse = try await supabase.client.functions.invoke(
                "voice-command",
                options: .init(body: body)
            )
            return response
        } catch {
            throw mapEdgeFunctionError(error, functionName: "voice-command")
        }
    }

    /// Send audio to the new-task Edge Function to create a task from voice.
    func newTask(audioURL: URL, groupId: UUID?) async throws -> NewTaskResponse {
        let base64 = try loadAudioBase64(from: audioURL)

        let body = NewTaskRequest(
            audio: base64,
            mimeType: "audio/mp4",
            groupId: groupId?.uuidString
        )

        do {
            let response: NewTaskResponse = try await supabase.client.functions.invoke(
                "new-task",
                options: .init(body: body)
            )
            return response
        } catch {
            throw mapEdgeFunctionError(error, functionName: "new-task")
        }
    }

    private func mapEdgeFunctionError(_ error: Error, functionName: String) -> TranscriptionError {
        if let funcError = error as? FunctionsError {
            switch funcError {
            case .httpError(let code, let data):
                let body = String(data: data, encoding: .utf8) ?? "no body"
                if code == 401 {
                    return .invalidResponse("Not authenticated. Please sign out and sign back in.")
                }
                if let json = try? JSONDecoder().decode([String: String].self, from: data),
                   let message = json["error"] {
                    return .invalidResponse(message)
                }
                return .invalidResponse("Server error (\(code)): \(body)")
            case .relayError:
                return .invalidResponse("Could not reach server. Check your connection.")
            }
        }
        return .invalidResponse(error.localizedDescription)
    }

    // MARK: - Helpers

    private func loadAudioBase64(from url: URL) throws -> String {
        let audioData = try Data(contentsOf: url)

        guard audioData.count >= 1024 else {
            throw TranscriptionError.recordingTooShort
        }

        return audioData.base64EncodedString()
    }
}

// MARK: - Errors

enum TranscriptionError: LocalizedError {
    case recordingTooShort
    case emptyTranscript
    case invalidResponse(String)

    var errorDescription: String? {
        switch self {
        case .recordingTooShort:
            "Recording is too short. Please speak for at least a second."
        case .emptyTranscript:
            "Could not understand the audio. Please try again."
        case .invalidResponse(let detail):
            "Unexpected response from server: \(detail)"
        }
    }
}
