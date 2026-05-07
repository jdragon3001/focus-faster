import AVFoundation

enum AudioServiceError: Error, LocalizedError {
    case sessionConfigurationFailed(Error)
    case recorderCreationFailed(Error)
    case alreadyRecording
    case notRecording
    case noRecordingURL
    case permissionDenied

    var errorDescription: String? {
        switch self {
        case .sessionConfigurationFailed(let error):
            return "Audio session configuration failed: \(error.localizedDescription)"
        case .recorderCreationFailed(let error):
            return "Could not create audio recorder: \(error.localizedDescription)"
        case .alreadyRecording:
            return "A recording is already in progress."
        case .notRecording:
            return "No recording in progress."
        case .noRecordingURL:
            return "Recording file URL is unavailable."
        case .permissionDenied:
            return "Microphone access is required to record. Please enable it in Settings."
        }
    }
}

actor AudioService {
    static let shared = AudioService()

    private var recorder: AVAudioRecorder?
    private var isCurrentlyRecording = false
    private var recordingURL: URL?
    private var maxDurationTask: Task<Void, Never>?
    private var interruptionObserver: (any NSObjectProtocol)?

    private let maxDuration: TimeInterval = 300 // 5 minutes hard stop

    private let recorderSettings: [String: Any] = [
        AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
        AVSampleRateKey: 44100,
        AVNumberOfChannelsKey: 1,
        AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue,
        AVEncoderBitRateKey: 64000
    ]

    private init() {}

    func startRecording() async throws -> URL {
        guard !isCurrentlyRecording else {
            throw AudioServiceError.alreadyRecording
        }

        // Request microphone permission BEFORE configuring the audio session.
        // AVAudioApplication is the current API on iOS 17+, which is the min deployment target.
        let permitted = await AVAudioApplication.requestRecordPermission()
        guard permitted else {
            throw AudioServiceError.permissionDenied
        }

        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.record, mode: .default)
            try session.setActive(true)
        } catch {
            throw AudioServiceError.sessionConfigurationFailed(error)
        }

        let fileURL = makeRecordingURL()
        self.recordingURL = fileURL

        let audioRecorder: AVAudioRecorder
        do {
            audioRecorder = try AVAudioRecorder(url: fileURL, settings: recorderSettings)
        } catch {
            throw AudioServiceError.recorderCreationFailed(error)
        }

        audioRecorder.isMeteringEnabled = true

        // Set file protection
        try? FileManager.default.setAttributes(
            [.protectionKey: FileProtectionType.complete],
            ofItemAtPath: fileURL.path
        )

        guard audioRecorder.record() else {
            throw AudioServiceError.recorderCreationFailed(
                NSError(domain: "AudioService", code: -1,
                        userInfo: [NSLocalizedDescriptionKey: "Failed to start recording"])
            )
        }

        recorder = audioRecorder
        isCurrentlyRecording = true

        observeInterruptions()
        scheduleMaxDurationStop()

        return fileURL
    }

    func stopRecording() async -> URL? {
        guard isCurrentlyRecording, let recorder else {
            return nil
        }

        recorder.stop()
        isCurrentlyRecording = false
        maxDurationTask?.cancel()
        maxDurationTask = nil
        removeInterruptionObserver()

        let url = recordingURL

        deactivateSession()

        self.recorder = nil
        self.recordingURL = nil

        return url
    }

    func currentAudioLevel() -> Float {
        guard let recorder, isCurrentlyRecording else { return 0 }
        recorder.updateMeters()
        // averagePower returns dB from -160 to 0; normalize to 0...1
        let dB = recorder.averagePower(forChannel: 0)
        let minDB: Float = -60
        let normalized = max(0, (dB - minDB) / abs(minDB))
        return normalized
    }

    func deleteRecording(at url: URL) {
        try? FileManager.default.removeItem(at: url)
    }

    // MARK: - Private

    private func makeRecordingURL() -> URL {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("focus_recordings", isDirectory: true)
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)

        let filename = "recording_\(UUID().uuidString).m4a"
        return directory.appendingPathComponent(filename)
    }

    private func scheduleMaxDurationStop() {
        maxDurationTask?.cancel()
        let service = self
        maxDurationTask = Task {
            try? await Task.sleep(for: .seconds(service.maxDuration))
            guard !Task.isCancelled else { return }
            _ = await service.stopRecording()
        }
    }

    private func observeInterruptions() {
        removeObserverInternal()
        let service = self
        let center = NotificationCenter.default
        let observer = center.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: nil,
            queue: .main
        ) { notification in
            guard let typeValue = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                  let type = AVAudioSession.InterruptionType(rawValue: typeValue) else {
                return
            }

            if type == .began {
                Task {
                    _ = await service.stopRecording()
                }
            }
        }

        interruptionObserver = observer
    }

    private func removeInterruptionObserver() {
        removeObserverInternal()
    }

    private func removeObserverInternal() {
        if let observer = interruptionObserver {
            NotificationCenter.default.removeObserver(observer)
            interruptionObserver = nil
        }
    }

    private nonisolated func deactivateSession() {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
