import Foundation

struct SubStep: Codable, Identifiable, Hashable {
    let id: UUID
    let userId: UUID
    let taskId: UUID
    var text: String
    var completed: Bool
    var completedAt: Date?
    var sortOrder: Int
    let createdAt: Date
    var updatedAt: Date?

    enum CodingKeys: String, CodingKey {
        case id
        case userId = "user_id"
        case taskId = "task_id"
        case text, completed
        case completedAt = "completed_at"
        case sortOrder = "sort_order"
        case createdAt = "created_at"
        case updatedAt = "updated_at"
    }
}
