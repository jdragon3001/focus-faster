import Testing
import Foundation
@testable import Focus

// The concurrency logic RealtimeManager depends on lives here, extracted so it is
// reachable without a live Realtime channel. Registration happens on the main
// actor while dispatch happens on the SDK's own context, so the lock and the
// snapshot-before-invoke are the parts that actually have to hold.

@Suite("HandlerRegistry")
struct HandlerRegistryTests {
    @Test
    func dispatchInvokesEveryRegisteredHandler() {
        let registry = HandlerRegistry<Int>()
        let received = Collector()

        registry.add { received.append($0) }
        registry.add { received.append($0 * 10) }

        registry.dispatch(7)

        #expect(received.sorted() == [7, 70])
    }

    @Test
    func aRemovedHandlerNoLongerFires() {
        let registry = HandlerRegistry<Int>()
        let received = Collector()

        let keep = registry.add { received.append($0) }
        let drop = registry.add { received.append($0 * 10) }
        registry.remove(drop)

        registry.dispatch(1)

        #expect(received.sorted() == [1])
        #expect(keep != drop)
    }

    @Test
    func removingAnUnknownIdIsANoOp() {
        let registry = HandlerRegistry<Int>()
        registry.add { _ in }

        registry.remove(UUID())

        #expect(registry.count == 1)
    }

    @Test
    func eachRegistrationGetsAUniqueId() {
        let registry = HandlerRegistry<Int>()
        let ids = (0..<50).map { _ in registry.add { _ in } }

        #expect(Set(ids).count == 50)
        #expect(registry.count == 50)
    }

    // The snapshot-before-invoke exists precisely so a handler may mutate the
    // registry while it is being dispatched. Without it these two deadlock.

    @Test(.timeLimit(.minutes(1)))
    func aHandlerCanRemoveItselfDuringItsOwnDispatch() {
        let registry = HandlerRegistry<Int>()
        let received = Collector()
        let idBox = IdBox()

        idBox.id = registry.add { value in
            received.append(value)
            if let id = idBox.id { registry.remove(id) }
        }

        registry.dispatch(1)
        registry.dispatch(2)

        // Fired once, then unregistered itself — the second dispatch found nothing.
        #expect(received.sorted() == [1])
        #expect(registry.count == 0)
    }

    @Test(.timeLimit(.minutes(1)))
    func aHandlerCanRegisterAnotherDuringItsOwnDispatch() {
        let registry = HandlerRegistry<Int>()
        let received = Collector()

        registry.add { value in
            received.append(value)
            registry.add { received.append($0 * 100) }
        }

        // The handler added mid-dispatch must not fire for the dispatch already in
        // flight — that iterates the snapshot taken before it existed.
        registry.dispatch(1)
        #expect(received.sorted() == [1])

        registry.dispatch(2)
        #expect(received.sorted() == [1, 2, 200])
    }

    @Test(.timeLimit(.minutes(1)))
    func concurrentAddRemoveAndDispatchDoNotCrashOrDeadlock() async {
        let registry = HandlerRegistry<Int>()

        await withTaskGroup(of: Void.self) { group in
            for i in 0..<200 {
                group.addTask {
                    let id = registry.add { _ in }
                    if i.isMultiple(of: 2) { registry.remove(id) }
                    registry.dispatch(i)
                }
            }
        }

        // 200 adds, half of them removed again.
        #expect(registry.count == 100)
    }
}

/// Handlers are `@Sendable` and run on arbitrary contexts, so the test's own
/// accumulator needs its own lock rather than relying on test-body isolation.
private final class Collector: @unchecked Sendable {
    private let lock = NSLock()
    private var values: [Int] = []

    func append(_ value: Int) {
        lock.lock()
        values.append(value)
        lock.unlock()
    }

    func sorted() -> [Int] {
        lock.lock()
        defer { lock.unlock() }
        return values.sorted()
    }
}

private final class IdBox: @unchecked Sendable {
    var id: UUID?
}
