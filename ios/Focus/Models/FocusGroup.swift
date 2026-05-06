import Foundation

struct FocusGroup: Codable, Identifiable, Hashable {
    let id: UUID
    let userId: UUID
    var name: String
    var color: String?
    var sortOrder: Int
    var isDefault: Bool
    let createdAt: Date
    var updatedAt: Date?

    enum CodingKeys: String, CodingKey {
        case id
        case userId = "user_id"
        case name, color
        case sortOrder = "sort_order"
        case isDefault = "is_default"
        case createdAt = "created_at"
        case updatedAt = "updated_at"
    }
}
