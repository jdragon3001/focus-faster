import Testing
import Foundation
@testable import Focus

// Covers RealtimeManager's own wiring: that each registry is distinct and that
// registration is safe under concurrent access. The dispatch semantics those
// registries rely on -- snapshot-before-invoke, reentrant add/remove from inside
// a handler -- live in HandlerRegistry and are covered by HandlerRegistryTests,
// which needs no live Realtime channel.
@Suite("RealtimeManager")
struct RealtimeManagerTests {
    @Test func addingAHandlerReturnsAFreshIdEachTime() {
        let manager = RealtimeManager.shared
        let firstId = manager.addTaskChangeHandler { _ in }
        let secondId = manager.addTaskChangeHandler { _ in }

        #expect(firstId != secondId)

        manager.removeTaskChangeHandler(firstId)
        manager.removeTaskChangeHandler(secondId)
    }

    @Test func removingAnUnknownIdIsANoOp() {
        let manager = RealtimeManager.shared
        // Never registered -- removing it must not crash.
        manager.removeTaskChangeHandler(UUID())
        manager.removeGroupChangeHandler(UUID())
        manager.removeSubStepChangeHandler(UUID())
        manager.removeLogEntryChangeHandler(UUID())
    }

    /// Hammers add/remove across all four handler registries from many
    /// concurrent tasks at once. The NSLock in RealtimeManager exists precisely
    /// to make this safe; a regression here would deadlock (caught by the time
    /// limit) or crash on a torn-dictionary write.
    @Test(.timeLimit(.minutes(1)))
    func addingAndRemovingHandlersFromManyTasksConcurrentlyDoesNotCrashOrDeadlock() async {
        let manager = RealtimeManager.shared

        let ids = await withTaskGroup(of: UUID.self) { group in
            for i in 0..<200 {
                group.addTask {
                    switch i % 4 {
                    case 0: return manager.addTaskChangeHandler { _ in }
                    case 1: return manager.addGroupChangeHandler { _ in }
                    case 2: return manager.addSubStepChangeHandler { _ in }
                    default: return manager.addLogEntryChangeHandler { _ in }
                    }
                }
            }
            var collected: [UUID] = []
            for await id in group { collected.append(id) }
            return collected
        }

        #expect(ids.count == 200)
        #expect(Set(ids).count == 200)

        await withTaskGroup(of: Void.self) { group in
            for (i, id) in ids.enumerated() {
                group.addTask {
                    switch i % 4 {
                    case 0: manager.removeTaskChangeHandler(id)
                    case 1: manager.removeGroupChangeHandler(id)
                    case 2: manager.removeSubStepChangeHandler(id)
                    default: manager.removeLogEntryChangeHandler(id)
                    }
                }
            }
            for await _ in group {}
        }
    }
}
