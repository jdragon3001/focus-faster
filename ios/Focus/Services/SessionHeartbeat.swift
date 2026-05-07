import Foundation
import Supabase

@Observable
final class SessionHeartbeat: @unchecked Sendable {
    static let shared = SessionHeartbeat()

    private(set) var isSessionActive = false
    private(set) var activeSessionId: UUID?
    private(set) var activeTaskId: UUID?

    private var heartbeatTimer: Timer?
    private let interval: TimeInterval = 15
    private let sessionRepo = SessionRepository.shared

    private init() {}

    @MainActor
    func start(sessionId: UUID, taskId: UUID) {
        activeSessionId = sessionId
        activeTaskId = taskId
        isSessionActive = true

        heartbeatTimer?.invalidate()
        heartbeatTimer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] _ in
            guard let self else { return }
            Task { @MainActor [weak self] in
                guard let self, let sessionId = self.activeSessionId else { return }
                try? await self.sessionRepo.updateHeartbeat(id: sessionId)
            }
        }

        Task {
            try? await sessionRepo.updateHeartbeat(id: sessionId)
        }

        updateSharedState()
        startLiveActivity()
    }

    @MainActor
    func stop() {
        heartbeatTimer?.invalidate()
        heartbeatTimer = nil
        activeSessionId = nil
        activeTaskId = nil
        isSessionActive = false

        SharedDefaults.shared.sharedTaskState = .empty

        Task {
            await LiveActivityManager.shared.endActivity()
        }
    }

    @MainActor
    func handleScenePhase(isActive: Bool) async {
        if isActive {
            guard let sessionId = activeSessionId, let taskId = activeTaskId else { return }

            do {
                let sessions = try await sessionRepo.fetchSessions(taskId: taskId)
                let current = sessions.first(where: { $0.id == sessionId })

                if current == nil || current?.endedAt != nil {
                    stop()
                } else {
                    try? await sessionRepo.updateHeartbeat(id: sessionId)
                    if heartbeatTimer == nil {
                        start(sessionId: sessionId, taskId: taskId)
                    }
                }
            } catch {
                if heartbeatTimer == nil, let sid = activeSessionId, let tid = activeTaskId {
                    start(sessionId: sid, taskId: tid)
                }
            }
        } else {
            heartbeatTimer?.invalidate()
            heartbeatTimer = nil
        }
    }

    @MainActor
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

    @MainActor
    private func updateSharedState() {
        if let taskId = activeTaskId {
            SharedDefaults.shared.currentTaskId = taskId.uuidString
        }
    }

    @MainActor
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
