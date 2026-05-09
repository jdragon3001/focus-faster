import AppIntents
import os

private let logger = Logger(subsystem: "com.focusfaster.app", category: "GlobalVoiceIntent")

struct GlobalVoiceIntent: AudioRecordingIntent {
    nonisolated(unsafe) static var title: LocalizedStringResource = "Toggle Recording"
    nonisolated(unsafe) static var description = IntentDescription("Start or stop a voice command recording in Focus")
    static let supportedModes: IntentModes = .background

    func perform() async throws -> some IntentResult {
        NSLog("[GlobalVoiceIntent] perform() called")
        let manager = BackgroundRecordingManager.shared
        let recording = await manager.isRecording

        NSLog("[GlobalVoiceIntent] currently recording: %@", recording ? "true" : "false")
        logger.info("Action Button pressed, currently recording: \(recording)")

        if recording {
            await manager.stopAndProcess()
        } else {
            await manager.start()
        }

        return .result()
    }
}
