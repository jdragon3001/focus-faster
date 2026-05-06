import Foundation

struct LogEntry: Codable, Identifiable, Hashable {
    let id: UUID
    let userId: UUID
    let taskId: UUID
    let sessionId: UUID
    var transcript: String
    var cleanedText: String?
    let createdAt: Date
    var updatedAt: Date?

    enum CodingKeys: String, CodingKey {
        case id
        case userId = "user_id"
        case taskId = "task_id"
        case sessionId = "session_id"
        case transcript
        case cleanedText = "cleaned_text"
        case createdAt = "created_at"
        case updatedAt = "updated_at"
    }
}
