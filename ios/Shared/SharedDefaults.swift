import Foundation
import WidgetKit

final class SharedDefaults: @unchecked Sendable {
    static let shared = SharedDefaults()

    private let defaults: UserDefaults?

    private init() {
        let suite = UserDefaults(suiteName: AppGroupConstants.suiteName)
        if suite == nil {
            // App Group entitlement is not configured in the provisioning profile.
            // Widget and extension data sharing will not work. Data is still stored
            // in the standard UserDefaults so the main app continues to function.
            // Fix: enable the App Groups capability in Xcode → Signing & Capabilities
            // for both the Focus target and the FocusWidget target, using the same
            // group identifier: group.com.focusfaster.app
            assertionFailure("[SharedDefaults] App Group container '\(AppGroupConstants.suiteName)' is null — enable App Groups in Signing & Capabilities")
        }
        defaults = suite ?? UserDefaults.standard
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
