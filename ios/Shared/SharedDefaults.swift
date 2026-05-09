import Foundation
import WidgetKit

final class SharedDefaults: @unchecked Sendable {
    static let shared = SharedDefaults()

    private let defaults: UserDefaults?

    private init() {
        let suite = UserDefaults(suiteName: AppGroupConstants.suiteName)
        if suite == nil {
            print("[SharedDefaults] App Group container '\(AppGroupConstants.suiteName)' is null — enable App Groups in Signing & Capabilities")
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

    // MARK: - Recording State

    var isRecording: Bool {
        get { defaults?.bool(forKey: AppGroupConstants.isRecordingKey) ?? false }
        set { defaults?.set(newValue, forKey: AppGroupConstants.isRecordingKey) }
    }

    var recordingURL: String? {
        get { defaults?.string(forKey: AppGroupConstants.recordingURLKey) }
        set { defaults?.set(newValue, forKey: AppGroupConstants.recordingURLKey) }
    }

    var recordingStartTime: Date? {
        get { defaults?.object(forKey: AppGroupConstants.recordingStartTimeKey) as? Date }
        set { defaults?.set(newValue, forKey: AppGroupConstants.recordingStartTimeKey) }
    }

    func clearRecordingState() {
        isRecording = false
        recordingURL = nil
        recordingStartTime = nil
    }

    private func reloadWidgets() {
        WidgetCenter.shared.reloadAllTimelines()
    }
}
