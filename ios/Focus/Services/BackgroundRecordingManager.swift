import Foundation

actor BackgroundRecordingManager {
    static let shared = BackgroundRecordingManager()

    private let audio = AudioService.shared
    private let defaults = SharedDefaults.shared

    private(set) var isRecording = false

    private init() {}
}
