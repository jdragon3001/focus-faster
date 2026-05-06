import ActivityKit
import Foundation

final class LiveActivityManager: @unchecked Sendable {
    static let shared = LiveActivityManager()

    private var currentActivity: Activity<FocusActivityAttributes>?

    private init() {}

    func startActivity(
        taskTitle: String,
        taskId: String,
        groupColor: String?,
        sessionStartedAt: Date,
        substepsCompleted: Int,
        substepsTotal: Int
    ) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }

        // End any existing activity before starting a new one
        if let existing = currentActivity {
            Task {
                await existing.end(nil, dismissalPolicy: .immediate)
            }
            currentActivity = nil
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
            currentActivity = try Activity.request(
                attributes: attributes,
                content: .init(state: state, staleDate: nil)
            )
        } catch {
            print("Failed to start live activity: \(error)")
        }
    }

    func updateActivity(
        substepsCompleted: Int,
        substepsTotal: Int,
        sessionStartedAt: Date
    ) async {
        guard let activity = currentActivity else { return }
        let state = FocusActivityAttributes.ContentState(
            sessionStartedAt: sessionStartedAt,
            substepsCompleted: substepsCompleted,
            substepsTotal: substepsTotal
        )
        await activity.update(ActivityContent(state: state, staleDate: nil))
    }

    func endActivity() async {
        guard let activity = currentActivity else { return }
        await activity.end(nil, dismissalPolicy: .after(.now.addingTimeInterval(3600)))
        currentActivity = nil
    }
}
