import Foundation
import Supabase

@Observable
@MainActor
final class SessionHeartbeat {
    static let shared = SessionHeartbeat()

    private(set) var isSessionActive = false
    private(set) var activeSessionId: UUID?
    private(set) var activeTaskId: UUID?

    private var heartbeatTimer: Timer?
    private let interval: TimeInterval = 15
    private let sessionRepo = SessionRepository.shared

    private init() {}

    func start(sessionId: UUID, taskId: UUID) {
        activeSessionId = sessionId
        activeTaskId = taskId
        isSessionActive = true

        // Start heartbeat timer — fires every 15s
        heartbeatTimer?.invalidate()
        heartbeatTimer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] _ in
            guard let self else { return }
            Task { @MainActor [weak self] in
                guard let self, let sessionId = self.activeSessionId else { return }
                try? await self.sessionRepo.updateHeartbeat(id: sessionId)
            }
        }

        // Send immediate heartbeat
        Task {
            try? await sessionRepo.updateHeartbeat(id: sessionId)
        }

        updateSharedState()
        startLiveActivity()
    }

    func stop() {
        heartbeatTimer?.invalidate()
        heartbeatTimer = nil
        activeSessionId = nil
        activeTaskId = nil
        isSessionActive = false

        // Clear shared state
        SharedDefaults.shared.sharedTaskState = .empty

        // End Live Activity
        Task {
            await LiveActivityManager.shared.endActivity()
        }
    }

    func handleScenePhase(isActive: Bool) async {
        if isActive {
            // Returning to foreground — check if session was swept
            guard let sessionId = activeSessionId, let taskId = activeTaskId else { return }

            do {
                let sessions = try await sessionRepo.fetchSessions(taskId: taskId)
                let current = sessions.first(where: { $0.id == sessionId })

                if current == nil || current?.endedAt != nil {
                    // Session was swept by pg_cron — auto-restart
                    let newSession = try await sessionRepo.startSession(taskId: taskId)
                    start(sessionId: newSession.id, taskId: taskId)
                    // Post notification for UI to show toast
                    NotificationCenter.default.post(name: .sessionRestarted, object: nil)
                } else {
                    // Session still alive — resume heartbeat
                    try? await sessionRepo.updateHeartbeat(id: sessionId)
                    // Restart timer if it was invalidated
                    if heartbeatTimer == nil {
                        start(sessionId: sessionId, taskId: taskId)
                    }
                }
            } catch {
                // Network error on foreground — just restart timer
                if heartbeatTimer == nil, let sid = activeSessionId, let tid = activeTaskId {
                    start(sessionId: sid, taskId: tid)
                }
            }
        } else {
            // Going to background — stop timer (saves battery)
            heartbeatTimer?.invalidate()
            heartbeatTimer = nil
        }
    }

    func updateActivityState(
        substepsCompleted: Int,
        substepsTotal: Int,
        sessionStartedAt: Date
    ) {
        Task {
            await LiveActivityManager.shared.updateActivity(
                substepsCompleted: substepsCompleted,
                substepsTotal: substepsTotal,
                sessionStartedAt: sessionStartedAt
            )
        }
    }

    private func updateSharedState() {
        // Ensure the currentTaskId is set for widget
        if let taskId = activeTaskId {
            SharedDefaults.shared.currentTaskId = taskId.uuidString
        }
    }

    private func startLiveActivity() {
        let state = SharedDefaults.shared.sharedTaskState
        guard !state.taskTitle.isEmpty else { return }

        LiveActivityManager.shared.startActivity(
            taskTitle: state.taskTitle,
            taskId: state.taskId,
            groupColor: state.groupColor,
            sessionStartedAt: state.sessionStartedAt ?? Date(),
            substepsCompleted: state.substepsCompleted,
            substepsTotal: state.substepsTotal
        )
    }
}

extension Notification.Name {
    static let sessionRestarted = Notification.Name("sessionRestarted")
}
