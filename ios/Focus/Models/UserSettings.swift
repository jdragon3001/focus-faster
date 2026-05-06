import Foundation

struct UserSettings: Codable {
    var theme: String
    var taskCompletionBehavior: String

    enum CodingKeys: String, CodingKey {
        case theme
        case taskCompletionBehavior = "taskCompletionBehavior"
    }

    static let `default` = UserSettings(theme: "dark", taskCompletionBehavior: "completed")
}
