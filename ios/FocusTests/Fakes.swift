import Foundation
@testable import Focus

// Fixture builders — every field is explicit so a model change breaks these
// loudly rather than silently changing what the tests assert.

enum Fixture {
    static let userId = UUID(uuidString: "00000000-0000-0000-0000-0000000000AA")!
    static let groupId = UUID(uuidString: "00000000-0000-0000-0000-0000000000BB")!
    static let taskId = UUID(uuidString: "00000000-0000-0000-0000-0000000000CC")!

    static func task(
        id: UUID = Fixture.taskId,
        title: String = "Write the audit",
        groupId: UUID = Fixture.groupId,
        endedAt: Date? = nil,
        createdAt: Date = Date(timeIntervalSince1970: 1_700_000_000)
    ) -> FocusTask {
        FocusTask(
            id: id,
            userId: userId,
            groupId: groupId,
            title: title,
            description: nil,
            createdAt: createdAt,
            endedAt: endedAt,
            updatedAt: nil
        )
    }

    static func subStep(
        id: UUID = UUID(),
        text: String = "step",
        completed: Bool = false,
        sortOrder: Int
    ) -> SubStep {
        SubStep(
            id: id,
            userId: userId,
            taskId: taskId,
            text: text,
            completed: completed,
            completedAt: completed ? Date(timeIntervalSince1970: 1_700_000_100) : nil,
            sortOrder: sortOrder,
            createdAt: Date(timeIntervalSince1970: 1_700_000_000),
            updatedAt: nil
        )
    }

    static func logEntry(
        id: UUID = UUID(),
        transcript: String = "did the thing",
        createdAt: Date = Date(timeIntervalSince1970: 1_700_000_000)
    ) -> LogEntry {
        LogEntry(
            id: id,
            userId: userId,
            taskId: taskId,
            transcript: transcript,
            cleanedText: nil,
            createdAt: createdAt,
            updatedAt: nil
        )
    }

    static func group(
        id: UUID = Fixture.groupId,
        name: String = "Work",
        isDefault: Bool = true
    ) -> FocusGroup {
        FocusGroup(
            id: id,
            userId: userId,
            name: name,
            color: nil,
            sortOrder: 0,
            isDefault: isDefault,
            createdAt: Date(timeIntervalSince1970: 1_700_000_000),
            updatedAt: nil
        )
    }
}

struct FakeError: Error, LocalizedError {
    var errorDescription: String? { "network is down" }
}

final class FakeTaskRepository: TaskRepositoryProtocol, @unchecked Sendable {
    var tasks: [FocusTask] = []
    var shouldThrow = false
    private(set) var deletedIds: [UUID] = []
    private(set) var updateCallCount = 0

    func fetchTasks(groupId: UUID?, activeOnly: Bool?) async throws -> [FocusTask] {
        if shouldThrow { throw FakeError() }
        return tasks.filter { task in
            (groupId == nil || task.groupId == groupId)
                && (activeOnly == nil || task.isActive == activeOnly)
        }
    }

    func fetchTask(id: UUID) async throws -> FocusTask? {
        if shouldThrow { throw FakeError() }
        return tasks.first { $0.id == id }
    }

    func createTask(title: String, groupId: UUID, description: String?) async throws -> FocusTask {
        if shouldThrow { throw FakeError() }
        let task = Fixture.task(id: UUID(), title: title, groupId: groupId)
        tasks.append(task)
        return task
    }

    func updateTask(id: UUID, title: String?, endedAt: Date?, groupId: UUID?) async throws -> FocusTask {
        updateCallCount += 1
        if shouldThrow { throw FakeError() }
        guard let idx = tasks.firstIndex(where: { $0.id == id }) else { throw FakeError() }
        var task = tasks[idx]
        if let title { task.title = title }
        if let endedAt { task.endedAt = endedAt }
        tasks[idx] = task
        return task
    }

    func deleteTask(id: UUID) async throws {
        if shouldThrow { throw FakeError() }
        deletedIds.append(id)
        tasks.removeAll { $0.id == id }
    }

    func searchTasks(query: String) async throws -> [FocusTask] {
        if shouldThrow { throw FakeError() }
        return tasks.filter { $0.title.localizedCaseInsensitiveContains(query) }
    }
}

final class FakeSubStepRepository: SubStepRepositoryProtocol, @unchecked Sendable {
    var subSteps: [SubStep] = []
    var shouldThrow = false
    private(set) var deletedIds: [UUID] = []

    func fetchSubSteps(taskId: UUID) async throws -> [SubStep] {
        if shouldThrow { throw FakeError() }
        return subSteps
    }

    func createSubStep(taskId: UUID, text: String, sortOrder: Int) async throws -> SubStep {
        if shouldThrow { throw FakeError() }
        let step = Fixture.subStep(text: text, sortOrder: sortOrder)
        subSteps.append(step)
        return step
    }

    func updateSubStep(id: UUID, text: String?, completed: Bool?) async throws -> SubStep {
        if shouldThrow { throw FakeError() }
        guard let idx = subSteps.firstIndex(where: { $0.id == id }) else { throw FakeError() }
        var step = subSteps[idx]
        if let text { step.text = text }
        if let completed { step.completed = completed }
        subSteps[idx] = step
        return step
    }

    func deleteSubStep(id: UUID) async throws {
        if shouldThrow { throw FakeError() }
        deletedIds.append(id)
        subSteps.removeAll { $0.id == id }
    }

    func reorderSubStep(id: UUID, newSortOrder: Int) async throws {
        if shouldThrow { throw FakeError() }
        guard let idx = subSteps.firstIndex(where: { $0.id == id }) else { return }
        subSteps[idx].sortOrder = newSortOrder
    }
}

final class FakeLogEntryRepository: LogEntryRepositoryProtocol, @unchecked Sendable {
    var entries: [LogEntry] = []
    var shouldThrow = false
    private(set) var deletedIds: [UUID] = []

    func fetchLogEntries(taskId: UUID) async throws -> [LogEntry] {
        if shouldThrow { throw FakeError() }
        return entries
    }

    func createLogEntry(taskId: UUID, transcript: String) async throws -> LogEntry {
        if shouldThrow { throw FakeError() }
        let entry = Fixture.logEntry(transcript: transcript)
        entries.append(entry)
        return entry
    }

    func updateLogEntry(id: UUID, cleanedText: String) async throws {
        if shouldThrow { throw FakeError() }
        guard let idx = entries.firstIndex(where: { $0.id == id }) else { return }
        entries[idx].cleanedText = cleanedText
    }

    func deleteLogEntry(id: UUID) async throws {
        if shouldThrow { throw FakeError() }
        deletedIds.append(id)
        entries.removeAll { $0.id == id }
    }
}

final class FakeGroupRepository: GroupRepositoryProtocol, @unchecked Sendable {
    var groups: [FocusGroup] = [Fixture.group()]
    var shouldThrow = false
    private(set) var deletedIds: [UUID] = []

    func fetchGroups() async throws -> [FocusGroup] {
        if shouldThrow { throw FakeError() }
        return groups
    }

    func createGroup(name: String, color: String?) async throws -> FocusGroup {
        if shouldThrow { throw FakeError() }
        let group = Fixture.group(id: UUID(), name: name, isDefault: false)
        groups.append(group)
        return group
    }

    func updateGroup(id: UUID, name: String?, color: String?) async throws -> FocusGroup {
        if shouldThrow { throw FakeError() }
        guard let idx = groups.firstIndex(where: { $0.id == id }) else { throw FakeError() }
        if let name { groups[idx].name = name }
        return groups[idx]
    }

    func deleteGroup(id: UUID) async throws {
        if shouldThrow { throw FakeError() }
        deletedIds.append(id)
        groups.removeAll { $0.id == id }
    }

    var deleteImpact: (tasks: Int, logs: Int) = (0, 0)

    func deleteImpact(groupId: UUID) async throws -> (tasks: Int, logs: Int) {
        if shouldThrow { throw FakeError() }
        return deleteImpact
    }
}
