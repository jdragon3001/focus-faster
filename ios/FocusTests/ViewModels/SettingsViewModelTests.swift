import Testing
import Foundation
@testable import Focus

@Suite("SettingsViewModel group deletion")
@MainActor
struct SettingsViewModelGroupDeleteTests {
    private func makeGroup() -> FocusGroup {
        FocusGroup(
            id: UUID(),
            userId: UUID(),
            name: "Client work",
            color: nil,
            sortOrder: 1,
            isDefault: false,
            createdAt: Date()
        )
    }

    @Test func showsWhatTheDeleteWillDestroy() async {
        let repo = FakeGroupRepository()
        repo.deleteImpact = (tasks: 3, logs: 7)
        let vm = SettingsViewModel(groupRepo: repo)
        let id = UUID()

        await vm.prepareDeleteGroup(id: id)

        #expect(vm.showDeleteGroupConfirmation)
        #expect(vm.pendingDeleteGroupId == id)
        #expect(vm.pendingDeleteGroupTaskCount == 3)
        #expect(vm.pendingDeleteGroupLogCount == 7)
    }

    // The counts drive the alert copy. A failed count used to fall back to zero,
    // which renders "This group is empty. It will be permanently deleted." — so a
    // dropped request turned a group full of unrecoverable voice recordings into
    // a one-tap cascade delete. Failing to count must block the alert entirely.
    @Test func refusesToConfirmWhenTheImpactCountFails() async {
        let repo = FakeGroupRepository()
        repo.deleteImpact = (tasks: 4, logs: 9)
        repo.shouldThrow = true
        let vm = SettingsViewModel(groupRepo: repo)

        await vm.prepareDeleteGroup(id: UUID())

        #expect(vm.showDeleteGroupConfirmation == false)
        #expect(vm.pendingDeleteGroupId == nil)
        #expect(vm.errorMessage != nil)
    }

    // confirmDeleteGroup is guarded by pendingDeleteGroupId, so clearing it above
    // has to actually prevent the delete — not just hide the alert.
    @Test func aBlockedConfirmationCannotDeleteAnything() async {
        let repo = FakeGroupRepository()
        let group = makeGroup()
        repo.groups = [group]
        repo.shouldThrow = true
        let vm = SettingsViewModel(groupRepo: repo)

        await vm.prepareDeleteGroup(id: group.id)
        repo.shouldThrow = false
        await vm.confirmDeleteGroup()

        #expect(repo.deletedIds.isEmpty)
        #expect(repo.groups.count == 1)
    }
}
