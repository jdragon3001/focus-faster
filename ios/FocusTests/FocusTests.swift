import Testing
import Foundation
import Supabase
@testable import Focus

// MARK: - UserSettings (JSONB blob)

@Suite("UserSettings")
struct UserSettingsTests {
    /// `user_settings` is `{ user_id, settings JSONB }`. The Swift model used to
    /// read `theme` / `taskCompletionBehavior` as flat columns, so loading always
    /// failed silently and saving never persisted anything.
    @Test func readsKeysOutOfTheBlob() {
        let blob: JSONObject = [
            "theme": .string("light"),
            "taskCompletionBehavior": .string("delete"),
        ]

        let settings = UserSettings(blob: blob)

        #expect(settings.theme == "light")
        #expect(settings.taskCompletionBehavior == "delete")
    }

    @Test func fallsBackToDefaultsForAFreshAccount() {
        let settings = UserSettings(blob: [:])

        #expect(settings.theme == UserSettings.default.theme)
        #expect(settings.taskCompletionBehavior == UserSettings.default.taskCompletionBehavior)
    }

    @Test func partialBlobKeepsDefaultForTheMissingKey() {
        let settings = UserSettings(blob: ["theme": .string("light")])

        #expect(settings.theme == "light")
        #expect(settings.taskCompletionBehavior == UserSettings.default.taskCompletionBehavior)
    }

    /// Saving must not wipe keys written by the web client.
    @Test func mergePreservesUnknownKeys() {
        let existing: JSONObject = [
            "theme": .string("dark"),
            "someWebOnlyKey": .string("keep me"),
        ]

        let merged = UserSettings(theme: "light", taskCompletionBehavior: "delete")
            .merged(into: existing)

        #expect(merged["theme"]?.stringValue == "light")
        #expect(merged["taskCompletionBehavior"]?.stringValue == "delete")
        #expect(merged["someWebOnlyKey"]?.stringValue == "keep me")
    }

    /// The web client can write any JSON shape into keys the iOS app has never
    /// heard of -- numbers, bools, nested objects/arrays, not just strings.
    /// merged(into:) must round-trip all of them untouched.
    @Test func mergePreservesUnknownKeysOfEveryJSONShape() {
        let existing: JSONObject = [
            "theme": .string("dark"),
            "webOnlyCount": .integer(7),
            "webOnlyFlag": .bool(true),
            "webOnlyNested": .object(["nested": .string("value")]),
            "webOnlyList": .array([.integer(1), .integer(2)]),
        ]

        let merged = UserSettings(theme: "light", taskCompletionBehavior: "delete")
            .merged(into: existing)

        #expect(merged["webOnlyCount"]?.intValue == 7)
        #expect(merged["webOnlyFlag"]?.boolValue == true)
        #expect(merged["webOnlyNested"]?.objectValue == ["nested": .string("value")])
        #expect(merged["webOnlyList"]?.arrayValue == [.integer(1), .integer(2)])
    }

    /// A blob with the right keys but the wrong JSON type (e.g. a web client
    /// bug wrote a number where iOS expects a string) must fall back to
    /// defaults rather than crash or silently store the wrong type.
    @Test func malformedValueTypesFallBackToDefaults() {
        let blob: JSONObject = [
            "theme": .integer(5),
            "taskCompletionBehavior": .null,
        ]

        let settings = UserSettings(blob: blob)

        #expect(settings.theme == UserSettings.default.theme)
        #expect(settings.taskCompletionBehavior == UserSettings.default.taskCompletionBehavior)
    }
}

// MARK: - TaskDetailViewModel

@Suite("TaskDetailViewModel")
@MainActor
struct TaskDetailViewModelTests {
    private func makeViewModel(
        taskRepo: FakeTaskRepository = FakeTaskRepository(),
        subStepRepo: FakeSubStepRepository = FakeSubStepRepository(),
        logRepo: FakeLogEntryRepository = FakeLogEntryRepository(),
        groupRepo: FakeGroupRepository = FakeGroupRepository()
    ) -> TaskDetailViewModel {
        TaskDetailViewModel(
            taskRepo: taskRepo,
            subStepRepo: subStepRepo,
            logEntryRepo: logRepo,
            groupRepo: groupRepo
        )
    }

    @Test func incompleteStepsSortAboveCompletedOnes() {
        let vm = makeViewModel()
        vm.subSteps = [
            Fixture.subStep(text: "done early", completed: true, sortOrder: 1000),
            Fixture.subStep(text: "todo later", completed: false, sortOrder: 3000),
            Fixture.subStep(text: "todo first", completed: false, sortOrder: 2000),
        ]

        #expect(vm.sortedSubSteps.map(\.text) == ["todo first", "todo later", "done early"])
    }

    @Test func loadsTaskWithItsStepsAndLogs() async {
        let taskRepo = FakeTaskRepository()
        taskRepo.tasks = [Fixture.task()]
        let subStepRepo = FakeSubStepRepository()
        subStepRepo.subSteps = [Fixture.subStep(text: "a", sortOrder: 1000)]
        let logRepo = FakeLogEntryRepository()
        logRepo.entries = [Fixture.logEntry(transcript: "worked on it")]

        let vm = makeViewModel(taskRepo: taskRepo, subStepRepo: subStepRepo, logRepo: logRepo)
        await vm.loadTaskDetail(id: Fixture.taskId)

        #expect(vm.task?.title == "Write the audit")
        #expect(vm.subSteps.count == 1)
        #expect(vm.logEntries.count == 1)
        #expect(vm.isLoading == false)
        #expect(vm.errorMessage == nil)
    }

    @Test func surfacesLoadFailureInsteadOfFailingSilently() async {
        let taskRepo = FakeTaskRepository()
        taskRepo.shouldThrow = true

        let vm = makeViewModel(taskRepo: taskRepo)
        await vm.loadTaskDetail(id: Fixture.taskId)

        #expect(vm.errorMessage != nil)
        #expect(vm.isLoading == false)
    }

    @Test func deletingASubStepRemovesItLocally() async {
        let subStepRepo = FakeSubStepRepository()
        let step = Fixture.subStep(text: "remove me", sortOrder: 1000)
        subStepRepo.subSteps = [step]

        let vm = makeViewModel(subStepRepo: subStepRepo)
        vm.subSteps = [step]
        await vm.deleteSubStep(id: step.id)

        #expect(vm.subSteps.isEmpty)
        #expect(subStepRepo.deletedIds == [step.id])
    }

    @Test func aFailedSubStepDeleteLeavesTheStepInPlace() async {
        let subStepRepo = FakeSubStepRepository()
        let step = Fixture.subStep(text: "keep me", sortOrder: 1000)
        subStepRepo.subSteps = [step]
        subStepRepo.shouldThrow = true

        let vm = makeViewModel(subStepRepo: subStepRepo)
        vm.subSteps = [step]
        await vm.deleteSubStep(id: step.id)

        #expect(vm.subSteps.count == 1)
        #expect(vm.errorMessage != nil)
    }

    @Test func togglingAStepFlipsItsCompletion() async {
        let subStepRepo = FakeSubStepRepository()
        let step = Fixture.subStep(text: "toggle me", completed: false, sortOrder: 1000)
        subStepRepo.subSteps = [step]

        let vm = makeViewModel(subStepRepo: subStepRepo)
        vm.subSteps = [step]
        await vm.toggleSubStep(id: step.id)

        #expect(vm.subSteps.first?.completed == true)
    }
}

// MARK: - DashboardViewModel

@Suite("DashboardViewModel")
@MainActor
struct DashboardViewModelTests {
    private func makeViewModel(
        taskRepo: FakeTaskRepository = FakeTaskRepository(),
        groupRepo: FakeGroupRepository = FakeGroupRepository()
    ) -> DashboardViewModel {
        DashboardViewModel(taskRepo: taskRepo, groupRepo: groupRepo)
    }

    @Test func searchIsCaseInsensitive() {
        let vm = makeViewModel()
        vm.tasks = [
            Fixture.task(id: UUID(), title: "Ship the iOS build"),
            Fixture.task(id: UUID(), title: "Write release notes"),
        ]

        vm.searchQuery = "ios"

        #expect(vm.filteredTasks.count == 1)
        #expect(vm.filteredTasks.first?.title == "Ship the iOS build")
    }

    @Test func emptySearchReturnsEverything() {
        let vm = makeViewModel()
        vm.tasks = [
            Fixture.task(id: UUID(), title: "One"),
            Fixture.task(id: UUID(), title: "Two"),
        ]

        vm.searchQuery = ""

        #expect(vm.filteredTasks.count == 2)
    }

    @Test func deletingATaskCallsTheRepository() async {
        let taskRepo = FakeTaskRepository()
        let task = Fixture.task(id: UUID(), title: "Delete me")
        taskRepo.tasks = [task]

        let vm = makeViewModel(taskRepo: taskRepo)
        vm.tasks = [task]
        await vm.deleteTask(id: task.id)

        #expect(taskRepo.deletedIds == [task.id])
    }
}

// MARK: - Model invariants

@Suite("FocusTask")
struct FocusTaskTests {
    /// Completion is derived from `ended_at`; there is no status column.
    @Test func aTaskIsActiveUntilItHasAnEndDate() {
        #expect(Fixture.task(endedAt: nil).isActive)
        #expect(Fixture.task(endedAt: nil).isCompleted == false)
    }

    @Test func aTaskWithAnEndDateIsCompleted() {
        let ended = Fixture.task(endedAt: Date(timeIntervalSince1970: 1_700_000_500))
        #expect(ended.isCompleted)
        #expect(ended.isActive == false)
    }
}
