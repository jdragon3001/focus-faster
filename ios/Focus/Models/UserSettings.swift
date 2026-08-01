import Foundation
import Supabase

/// `user_settings` stores one JSONB blob per user (`user_id`, `settings`) --
/// not flat columns. Web writes these same keys into that blob, so the key
/// names here must stay in sync with `web/src/pages/Settings.tsx`.
struct UserSettings: Codable {
    var theme: String
    var taskCompletionBehavior: String

    static let `default` = UserSettings(theme: "dark", taskCompletionBehavior: "completed")

    enum Key {
        static let theme = "theme"
        static let taskCompletionBehavior = "taskCompletionBehavior"
    }

    init(theme: String, taskCompletionBehavior: String) {
        self.theme = theme
        self.taskCompletionBehavior = taskCompletionBehavior
    }

    /// Reads the keys this app owns, falling back to defaults for anything the
    /// blob doesn't carry yet (a fresh account starts as `{}`).
    init(blob: JSONObject) {
        self.theme = blob[Key.theme]?.stringValue ?? UserSettings.default.theme
        self.taskCompletionBehavior = blob[Key.taskCompletionBehavior]?.stringValue
            ?? UserSettings.default.taskCompletionBehavior
    }

    /// Merges this app's keys over the existing blob so keys written by another
    /// surface are preserved rather than clobbered.
    func merged(into blob: JSONObject) -> JSONObject {
        var merged = blob
        merged[Key.theme] = .string(theme)
        merged[Key.taskCompletionBehavior] = .string(taskCompletionBehavior)
        return merged
    }
}

/// Row shape for `select("settings")`.
struct UserSettingsRow: Codable {
    var settings: JSONObject
}
