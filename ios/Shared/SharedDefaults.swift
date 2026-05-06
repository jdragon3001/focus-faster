import Foundation
import WidgetKit

final class SharedDefaults: @unchecked Sendable {
    static let shared = SharedDefaults()

    private let defaults: UserDefaults?

    private init() {
        defaults = UserDefaults(suiteName: AppGroupConstants.suiteName)
    }

    var currentTaskId: String? {
        get { defaults?.string(forKey: AppGroupConstants.currentTaskIdKey) }
        set {
            defaults?.set(newValue, forKey: AppGroupConstants.currentTaskIdKey)
            reloadWidgets()
        }
    }

    var sharedTaskState: SharedTaskState {
        get {
            guard let data = defaults?.data(forKey: AppGroupConstants.sharedTaskStateKey),
                  let state = try? JSONDecoder().decode(SharedTaskState.self, from: data)
            else { return .empty }
            return state
        }
        set {
            if let data = try? JSONEncoder().encode(newValue) {
                defaults?.set(data, forKey: AppGroupConstants.sharedTaskStateKey)
            }
            reloadWidgets()
        }
    }

    private func reloadWidgets() {
        WidgetCenter.shared.reloadAllTimelines()
    }
}
