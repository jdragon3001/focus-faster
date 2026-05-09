import Foundation
import UIKit
import os

private let logger = Logger(subsystem: "com.focusfaster.app", category: "BackgroundRecording")

actor BackgroundRecordingManager {
    static let shared = BackgroundRecordingManager()

    private let audio = AudioService.shared
    private let transcription = TranscriptionService.shared
    private let executor = VoiceCommandExecutor.shared
    private let defaults = SharedDefaults.shared

    private(set) var isRecording = false

    private init() {}

    func start() async {
        guard !isRecording else {
            NSLog("[BackgroundRecording] start() called but already recording")
            return
        }

        NSLog("[BackgroundRecording] attempting to start recording")
        do {
            let url = try await audio.startRecording()
            isRecording = true
            defaults.isRecording = true
            defaults.recordingURL = url.path
            defaults.recordingStartTime = Date()

            await audio.setOnAutoStop { audioURL in
                await BackgroundRecordingManager.shared.handleAutoStop(audioURL: audioURL)
            }

            NSLog("[BackgroundRecording] recording started: %@", url.lastPathComponent)
        } catch {
            NSLog("[BackgroundRecording] FAILED to start: %@", error.localizedDescription)
        }
    }

    func stopAndProcess() async {
        logger.info("Stopping recording")
        isRecording = false
        await audio.setOnAutoStop(nil)

        guard let audioURL = await audio.stopRecording() else {
            logger.warning("No audio URL after stopping")
            defaults.clearRecordingState()
            return
        }

        defaults.clearRecordingState()
        await processWithBackgroundTask(audioURL: audioURL)
    }

    // MARK: - Auto-Stop

    private func handleAutoStop(audioURL: URL) async {
        logger.info("Auto-stop triggered")
        isRecording = false
        defaults.clearRecordingState()
        await processWithBackgroundTask(audioURL: audioURL)
    }

    // MARK: - Process Audio

    private func processWithBackgroundTask(audioURL: URL) async {
        let holder = BackgroundTaskHolder()
        let taskID = await UIApplication.shared.beginBackgroundTask {
            try? FileManager.default.removeItem(at: audioURL)
            UIApplication.shared.endBackgroundTask(holder.id)
        }
        holder.id = taskID

        await processAudio(at: audioURL)

        if holder.id != .invalid {
            await UIApplication.shared.endBackgroundTask(holder.id)
        }
    }

    private func processAudio(at audioURL: URL) async {
        logger.info("Processing audio")
        do {
            let currentTaskId: UUID? = {
                if let stored = SharedDefaults.shared.currentTaskId {
                    return UUID(uuidString: stored)
                }
                return nil
            }()

            let response = try await transcription.voiceCommand(
                audioURL: audioURL,
                currentTaskId: currentTaskId,
                currentGroupId: nil,
                intent: nil
            )

            _ = try await executor.executeActions(response.actions)
            await audio.deleteRecording(at: audioURL)
            logger.info("Audio processed successfully")
        } catch {
            logger.error("Audio processing failed: \(error.localizedDescription)")
            await audio.deleteRecording(at: audioURL)
        }
    }
}

private final class BackgroundTaskHolder: @unchecked Sendable {
    var id: UIBackgroundTaskIdentifier = .invalid
}
