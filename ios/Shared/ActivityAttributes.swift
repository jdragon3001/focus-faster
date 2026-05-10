import ActivityKit
import Foundation

struct FocusActivityAttributes: ActivityAttributes {
    let taskTitle: String
    let taskId: String
    let groupColor: String?

    struct ContentState: Codable, Hashable {
        var sessionStartedAt: Date
        var substepsCompleted: Int
        var substepsTotal: Int
    }
}

