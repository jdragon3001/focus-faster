import Foundation

/// Thread-safe registry of multiple subscribers for one change stream.
///
/// Registration happens on the main actor (view models) while dispatch happens on
/// the Realtime SDK's own context, so every access goes through the lock. Swift
/// Dictionary is not thread-safe and the `@unchecked Sendable` on the owning type
/// disables the compiler check that would otherwise catch this.
final class HandlerRegistry<Payload>: @unchecked Sendable {
    private let lock = NSLock()
    private var handlers: [UUID: @Sendable (Payload) -> Void] = [:]

    @discardableResult
    func add(_ handler: @escaping @Sendable (Payload) -> Void) -> UUID {
        let id = UUID()
        lock.lock()
        handlers[id] = handler
        lock.unlock()
        return id
    }

    func remove(_ id: UUID) {
        lock.lock()
        handlers[id] = nil
        lock.unlock()
    }

    /// Snapshots the handlers under the lock, then invokes them outside it, so a
    /// handler may register or remove during its own dispatch without deadlocking.
    func dispatch(_ payload: Payload) {
        lock.lock()
        let snapshot = Array(handlers.values)
        lock.unlock()
        snapshot.forEach { $0(payload) }
    }

    var count: Int {
        lock.lock()
        defer { lock.unlock() }
        return handlers.count
    }
}
