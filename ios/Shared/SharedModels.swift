import Foundation

struct SharedTaskState: Codable {
    let taskTitle: String
    let taskId: String
    let groupColor: String?
    let sessionStartedAt: Date?
    let substepsCompleted: Int
    let substepsTotal: Int

    static let empty = SharedTaskState(
        taskTitle: "",
        taskId: "",
        groupColor: nil,
        sessionStartedAt: nil,
        substepsCompleted: 0,
        substepsTotal: 0
    )
}
