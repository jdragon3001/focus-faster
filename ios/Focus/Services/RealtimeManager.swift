import Foundation
import Supabase

@Observable
final class RealtimeManager: @unchecked Sendable {
    static let shared = RealtimeManager()

    private var channel: RealtimeChannelV2?
    private var subscriptions: [RealtimeSubscription] = []
    private var subscriptionTask: Task<Void, Never>?
    private(set) var isSubscribed = false

    // Multi-subscriber handler registries -- use add/remove methods below
    private var taskChangeHandlers: [UUID: @Sendable (AnyAction) -> Void] = [:]
    private var groupChangeHandlers: [UUID: @Sendable (AnyAction) -> Void] = [:]
    private var subStepChangeHandlers: [UUID: @Sendable (AnyAction) -> Void] = [:]
    private var sessionChangeHandlers: [UUID: @Sendable (AnyAction) -> Void] = [:]
    private var logEntryChangeHandlers: [UUID: @Sendable (AnyAction) -> Void] = [:]

    private init() {}

    func subscribe() {
        guard !isSubscribed else { return }
        isSubscribed = true

        let client = SupabaseService.shared.client
        let ch = client.realtimeV2.channel("app-changes")

        // Register all postgres change listeners BEFORE subscribing
        let taskSub = ch.onPostgresChange(AnyAction.self, table: "tasks") { [weak self] action in
            self?.taskChangeHandlers.values.forEach { $0(action) }
        }

        let groupSub = ch.onPostgresChange(AnyAction.self, table: "groups") { [weak self] action in
            self?.groupChangeHandlers.values.forEach { $0(action) }
        }

        let subStepSub = ch.onPostgresChange(AnyAction.self, table: "substeps") { [weak self] action in
            self?.subStepChangeHandlers.values.forEach { $0(action) }
        }

        let sessionSub = ch.onPostgresChange(AnyAction.self, table: "sessions") { [weak self] action in
            self?.sessionChangeHandlers.values.forEach { $0(action) }
        }

        let logEntrySub = ch.onPostgresChange(AnyAction.self, table: "log_entries") { [weak self] action in
            self?.logEntryChangeHandlers.values.forEach { $0(action) }
        }

        subscriptions = [taskSub, groupSub, subStepSub, sessionSub, logEntrySub]
        channel = ch

        // Subscribe in a background task
        subscriptionTask = Task { [weak self] in
            do {
                try await ch.subscribeWithError()
            } catch {
                self?.isSubscribed = false
            }
        }
    }

    func unsubscribe() {
        subscriptionTask?.cancel()
        subscriptionTask = nil

        if let ch = channel {
            Task {
                await SupabaseService.shared.client.realtimeV2.removeChannel(ch)
            }
        }

        // Cancel individual subscriptions
        for sub in subscriptions {
            sub.cancel()
        }
        subscriptions = []
        channel = nil
        isSubscribed = false
    }

    func handleScenePhaseChange(isActive: Bool) {
        if isActive {
            subscribe()
        } else {
            unsubscribe()
        }
    }

    // MARK: - Handler Registration

    @discardableResult
    func addTaskChangeHandler(_ handler: @escaping @Sendable (AnyAction) -> Void) -> UUID {
        let id = UUID()
        taskChangeHandlers[id] = handler
        return id
    }

    func removeTaskChangeHandler(_ id: UUID) {
        taskChangeHandlers[id] = nil
    }

    @discardableResult
    func addGroupChangeHandler(_ handler: @escaping @Sendable (AnyAction) -> Void) -> UUID {
        let id = UUID()
        groupChangeHandlers[id] = handler
        return id
    }

    func removeGroupChangeHandler(_ id: UUID) {
        groupChangeHandlers[id] = nil
    }

    @discardableResult
    func addSubStepChangeHandler(_ handler: @escaping @Sendable (AnyAction) -> Void) -> UUID {
        let id = UUID()
        subStepChangeHandlers[id] = handler
        return id
    }

    func removeSubStepChangeHandler(_ id: UUID) {
        subStepChangeHandlers[id] = nil
    }

    @discardableResult
    func addSessionChangeHandler(_ handler: @escaping @Sendable (AnyAction) -> Void) -> UUID {
        let id = UUID()
        sessionChangeHandlers[id] = handler
        return id
    }

    func removeSessionChangeHandler(_ id: UUID) {
        sessionChangeHandlers[id] = nil
    }

    @discardableResult
    func addLogEntryChangeHandler(_ handler: @escaping @Sendable (AnyAction) -> Void) -> UUID {
        let id = UUID()
        logEntryChangeHandlers[id] = handler
        return id
    }

    func removeLogEntryChangeHandler(_ id: UUID) {
        logEntryChangeHandlers[id] = nil
    }
}
