import Foundation
import Supabase

@Observable
final class NewTaskViewModel: @unchecked Sendable {
    var title: String = ""
    var subStepTexts: [String] = [""]
    var selectedGroupId: UUID?
    var isCreating = false
    var errorMessage: String?
    var groups: [FocusGroup] = []
    var createdTask: FocusTask?

    // Voice input state
    var isRecordingVoice = false
    var isTranscribingVoice = false
    var voiceRecordingDuration: TimeInterval = 0
    var voiceAudioLevel: Float = 0

    private var voiceRecordingURL: URL?
    private var voiceDurationTimer: Timer?
    private var voiceLevelTimer: Timer?
    private var voiceRecordingStart: Date?

    private let taskRepo: TaskRepository
    private let groupRepo: GroupRepository
    private let subStepRepo: SubStepRepository
    private let sessionRepo: SessionRepository
    private let audioService = AudioService.shared
    private let transcriptionService = TranscriptionService.shared

    init(
        taskRepo: TaskRepository = .shared,
        groupRepo: GroupRepository = .shared,
        subStepRepo: SubStepRepository = .shared,
        sessionRepo: SessionRepository = .shared
    ) {
        self.taskRepo = taskRepo
        self.groupRepo = groupRepo
        self.subStepRepo = subStepRepo
        self.sessionRepo = sessionRepo
    }

    // MARK: - Validation

    var isValid: Bool {
        !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && selectedGroupId != nil
    }

    // MARK: - Data Loading

    func loadGroups() async {
        do {
            groups = try await groupRepo.fetchGroups()
            if selectedGroupId == nil {
                selectedGroupId = groups.first(where: { $0.isDefault })?.id ?? groups.first?.id
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    // MARK: - SubStep Management

    func addSubStep() {
        subStepTexts.append("")
    }

    func removeSubStep(at index: Int) {
        guard subStepTexts.count > 1 || !subStepTexts[index].isEmpty else {
            subStepTexts[index] = ""
            return
        }
        if subStepTexts.count > 1 {
            subStepTexts.remove(at: index)
        }
    }

    // MARK: - Create Task

    func createTask() async -> Bool {
        guard isValid, let groupId = selectedGroupId else {
            errorMessage = "Please enter a title and select a group"
            return false
        }

        let trimmedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        isCreating = true
        errorMessage = nil

        do {
            // Create the task
            let task = try await taskRepo.createTask(title: trimmedTitle, groupId: groupId)
            createdTask = task

            // Create substeps (skip empty ones)
            let validSteps = subStepTexts
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty }

            for (index, stepText) in validSteps.enumerated() {
                _ = try await subStepRepo.createSubStep(
                    taskId: task.id,
                    text: stepText,
                    sortOrder: (index + 1) * 1000
                )
            }

            // Start a session automatically
            _ = try await sessionRepo.startSession(taskId: task.id)

            // Set as current task
            SharedDefaults.shared.currentTaskId = task.id.uuidString

            isCreating = false
            return true
        } catch {
            errorMessage = error.localizedDescription
            isCreating = false
            return false
        }
    }

    // MARK: - Voice Input

    func toggleVoiceRecording() async {
        if isRecordingVoice {
            await stopVoiceAndTranscribe()
        } else {
            await startVoiceRecording()
        }
    }

    private func startVoiceRecording() async {
        errorMessage = nil

        do {
            let url = try await audioService.startRecording()
            voiceRecordingURL = url
            voiceRecordingStart = Date()
            isRecordingVoice = true
            voiceRecordingDuration = 0

            voiceDurationTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
                guard let self else { return }
                Task { @MainActor [weak self] in
                    guard let self, let start = self.voiceRecordingStart else { return }
                    self.voiceRecordingDuration = Date().timeIntervalSince(start)
                }
            }

            voiceLevelTimer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
                guard let self else { return }
                Task { @MainActor [weak self] in
                    guard let self else { return }
                    let level = await AudioService.shared.currentAudioLevel()
                    self.voiceAudioLevel = level
                }
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func stopVoiceAndTranscribe() async {
        voiceDurationTimer?.invalidate()
        voiceDurationTimer = nil
        voiceLevelTimer?.invalidate()
        voiceLevelTimer = nil
        isRecordingVoice = false

        let url = await audioService.stopRecording()
        voiceRecordingURL = url

        guard let audioURL = url else {
            errorMessage = "No recording captured."
            return
        }

        defer {
            Task { await AudioService.shared.deleteRecording(at: audioURL) }
        }

        isTranscribingVoice = true

        do {
            let response = try await transcriptionService.newTask(
                audioURL: audioURL,
                groupId: selectedGroupId
            )

            // Populate title from the created task
            title = response.task.title

            // The edge function created the task, store it
            createdTask = response.task
        } catch {
            errorMessage = error.localizedDescription
        }

        isTranscribingVoice = false
    }

    // MARK: - Reset

    func reset() {
        title = ""
        subStepTexts = [""]
        selectedGroupId = groups.first(where: { $0.isDefault })?.id ?? groups.first?.id
        errorMessage = nil
        createdTask = nil
        isRecordingVoice = false
        isTranscribingVoice = false
        voiceRecordingDuration = 0
        voiceAudioLevel = 0
        if let url = voiceRecordingURL {
            Task { await AudioService.shared.deleteRecording(at: url) }
        }
        voiceRecordingURL = nil
        voiceRecordingStart = nil
        voiceDurationTimer?.invalidate()
        voiceDurationTimer = nil
        voiceLevelTimer?.invalidate()
        voiceLevelTimer = nil
    }
}
