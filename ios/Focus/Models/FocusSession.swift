import Foundation

struct FocusSession: Codable, Identifiable, Hashable {
    let id: UUID
    let userId: UUID
    let taskId: UUID
    let startedAt: Date
    var endedAt: Date?
    var lastHeartbeatAt: Date?
    var summary: String?
    var updatedAt: Date?

    enum CodingKeys: String, CodingKey {
        case id
        case userId = "user_id"
        case taskId = "task_id"
        case startedAt = "started_at"
        case endedAt = "ended_at"
        case lastHeartbeatAt = "last_heartbeat_at"
        case summary
        case updatedAt = "updated_at"
    }

    var isOpen: Bool { endedAt == nil }
}
