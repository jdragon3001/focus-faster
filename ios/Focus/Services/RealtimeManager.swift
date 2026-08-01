import Foundation
import Supabase

@Observable
final class RealtimeManager: @unchecked Sendable {
    static let shared = RealtimeManager()

    private var channel: RealtimeChannelV2?
    private var subscriptions: [RealtimeSubscription] = []
    private var subscriptionTask: Task<Void, Never>?
    private(set) var isSubscribed = false

    // Multi-subscriber handler registries. HandlerRegistry owns the locking; see
    // its docs for why dispatch snapshots before invoking.
    let taskChangeHandlers = HandlerRegistry<AnyAction>()
    let groupChangeHandlers = HandlerRegistry<AnyAction>()
    let subStepChangeHandlers = HandlerRegistry<AnyAction>()
    let logEntryChangeHandlers = HandlerRegistry<AnyAction>()

    private init() {}

    func subscribe() {
        guard !isSubscribed else { return }
        isSubscribed = true

        let client = SupabaseService.shared.client
        let ch = client.realtimeV2.channel("app-changes")

        // Register all postgres change listeners BEFORE subscribing
        let taskSub = ch.onPostgresChange(AnyAction.self, table: "tasks") { [weak self] action in
            self?.taskChangeHandlers.dispatch(action)
        }

        let groupSub = ch.onPostgresChange(AnyAction.self, table: "groups") { [weak self] action in
            self?.groupChangeHandlers.dispatch(action)
        }

        let subStepSub = ch.onPostgresChange(AnyAction.self, table: "substeps") { [weak self] action in
            self?.subStepChangeHandlers.dispatch(action)
        }

        let logEntrySub = ch.onPostgresChange(AnyAction.self, table: "log_entries") { [weak self] action in
            self?.logEntryChangeHandlers.dispatch(action)
        }

        subscriptions = [taskSub, groupSub, subStepSub, logEntrySub]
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
        taskChangeHandlers.add(handler)
    }

    func removeTaskChangeHandler(_ id: UUID) {
        taskChangeHandlers.remove(id)
    }

    @discardableResult
    func addGroupChangeHandler(_ handler: @escaping @Sendable (AnyAction) -> Void) -> UUID {
        groupChangeHandlers.add(handler)
    }

    func removeGroupChangeHandler(_ id: UUID) {
        groupChangeHandlers.remove(id)
    }

    @discardableResult
    func addSubStepChangeHandler(_ handler: @escaping @Sendable (AnyAction) -> Void) -> UUID {
        subStepChangeHandlers.add(handler)
    }

    func removeSubStepChangeHandler(_ id: UUID) {
        subStepChangeHandlers.remove(id)
    }

    @discardableResult
    func addLogEntryChangeHandler(_ handler: @escaping @Sendable (AnyAction) -> Void) -> UUID {
        logEntryChangeHandlers.add(handler)
    }

    func removeLogEntryChangeHandler(_ id: UUID) {
        logEntryChangeHandlers.remove(id)
    }
}
