import Foundation
import Combine

@Observable
@MainActor
final class VoiceLogViewModel {
    enum Phase { case idle, recording, transcribing, done, error }

    var phase: Phase = .idle
    var recordingDuration: TimeInterval = 0
    var audioLevel: Float = 0
    var transcript: String = ""
    var errorMessage: String?
    var taskTitle: String = ""

    private var recordingURL: URL?
    private var durationTimer: Timer?
    private var levelTimer: Timer?
    private var recordingStartDate: Date?
    private let maxDuration: TimeInterval = 300

    private let audioService = AudioService.shared

    func toggleRecording(taskId: UUID, sessionId: UUID) async {
        switch phase {
        case .idle:
            await startRecording()
        case .recording:
            await stopRecording()
            await transcribe(taskId: taskId, sessionId: sessionId)
        case .transcribing, .done, .error:
            break
        }
    }

    func startRecording() async {
        errorMessage = nil
        transcript = ""

        do {
            let url = try await audioService.startRecording()
            recordingURL = url
            recordingStartDate = Date()
            phase = .recording

            startDurationTimer()
            startLevelTimer()
        } catch {
            errorMessage = error.localizedDescription
            phase = .error
        }
    }

    func stopRecording() async {
        stopTimers()

        let url = await audioService.stopRecording()
        recordingURL = url
    }

    func transcribe(taskId: UUID, sessionId: UUID) async {
        guard let url = recordingURL else {
            errorMessage = "No recording available."
            phase = .error
            return
        }

        phase = .transcribing

        do {
            let response = try await TranscriptionService.shared.transcribe(
                audioURL: url,
                taskId: taskId,
                sessionId: sessionId
            )
            transcript = response.transcript
            phase = .done
        } catch {
            errorMessage = error.localizedDescription
            phase = .error
        }

        // Clean up the recording file regardless of outcome
        await AudioService.shared.deleteRecording(at: url)
    }

    func reset() {
        stopTimers()
        phase = .idle
        recordingDuration = 0
        audioLevel = 0
        transcript = ""
        errorMessage = nil
        recordingURL = nil
        recordingStartDate = nil
    }

    // MARK: - Timers

    private func startDurationTimer() {
        recordingDuration = 0
        durationTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let self, let start = self.recordingStartDate else { return }
                let elapsed = Date().timeIntervalSince(start)
                self.recordingDuration = elapsed

                if elapsed >= self.maxDuration, self.phase == .recording {
                    await self.stopRecording()
                }
            }
        }
    }

    private func startLevelTimer() {
        // Use a 100ms interval to avoid spawning tasks faster than they resolve.
        // AudioService is an actor so each currentAudioLevel() call hops to its
        // executor; firing at 50ms risks a backlog of pending actor tasks.
        levelTimer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            guard let self else { return }
            Task { @MainActor [weak self] in
                guard let self else { return }
                let level = await AudioService.shared.currentAudioLevel()
                self.audioLevel = level
            }
        }
    }

    private func stopTimers() {
        durationTimer?.invalidate()
        durationTimer = nil
        levelTimer?.invalidate()
        levelTimer = nil
    }

    private func formattedDuration(_ interval: TimeInterval) -> String {
        let totalSeconds = Int(max(0, interval))
        let minutes = totalSeconds / 60
        let seconds = totalSeconds % 60
        return String(format: "%d:%02d", minutes, seconds)
    }
}
