import Foundation

struct FocusTask: Codable, Identifiable, Hashable {
    let id: UUID
    let userId: UUID
    let groupId: UUID
    var title: String
    var description: String?
    var status: String // "active" or "completed"
    let createdAt: Date
    var endedAt: Date?
    var updatedAt: Date?

    enum CodingKeys: String, CodingKey {
        case id
        case userId = "user_id"
        case groupId = "group_id"
        case title, description, status
        case createdAt = "created_at"
        case endedAt = "ended_at"
        case updatedAt = "updated_at"
    }

    var isActive: Bool { status == "active" }
    var isCompleted: Bool { status == "completed" }
}
