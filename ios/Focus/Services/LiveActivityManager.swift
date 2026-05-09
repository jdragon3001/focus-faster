import ActivityKit
import Foundation

final class LiveActivityManager: @unchecked Sendable {
    static let shared = LiveActivityManager()

    private let lock = NSLock()
    private var _currentActivity: Activity<FocusActivityAttributes>?
    private init() {}

    // MARK: - Thread-safe accessors

    private func getActivity() -> Activity<FocusActivityAttributes>? {
        lock.lock()
        defer { lock.unlock() }
        return _currentActivity
    }

    private func setActivity(_ activity: Activity<FocusActivityAttributes>?) {
        lock.lock()
        defer { lock.unlock() }
        _currentActivity = activity
    }

    private func takeActivity() -> Activity<FocusActivityAttributes>? {
        lock.lock()
        defer { lock.unlock() }
        let ref = _currentActivity
        _currentActivity = nil
        return ref
    }

    // MARK: - Session Live Activity

    func startActivity(
        taskTitle: String,
        taskId: String,
        groupColor: String?,
        sessionStartedAt: Date,
        substepsCompleted: Int,
        substepsTotal: Int
    ) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }

        if let existing = takeActivity() {
            Task { await existing.end(nil, dismissalPolicy: .immediate) }
        }

        let attributes = FocusActivityAttributes(
            taskTitle: taskTitle,
            taskId: taskId,
            groupColor: groupColor
        )
        let state = FocusActivityAttributes.ContentState(
            sessionStartedAt: sessionStartedAt,
            substepsCompleted: substepsCompleted,
            substepsTotal: substepsTotal
        )

        do {
            let activity = try Activity.request(
                attributes: attributes,
                content: .init(state: state, staleDate: nil)
            )
            setActivity(activity)
        } catch {
            print("Failed to start live activity: \(error)")
        }
    }

    func updateActivity(
        substepsCompleted: Int,
        substepsTotal: Int,
        sessionStartedAt: Date
    ) async {
        guard let activity = getActivity() else { return }
        let state = FocusActivityAttributes.ContentState(
            sessionStartedAt: sessionStartedAt,
            substepsCompleted: substepsCompleted,
            substepsTotal: substepsTotal
        )
        await activity.update(ActivityContent(state: state, staleDate: nil))
    }

    func endActivity() async {
        guard let activity = takeActivity() else { return }
        await activity.end(nil, dismissalPolicy: .after(.now.addingTimeInterval(3600)))
    }

}
