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
    private var autoStopHandler: (@Sendable (URL) async -> Void)?

    private let maxDuration: TimeInterval = 300

    var isRecording: Bool { isCurrentlyRecording }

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

        let currentPermission = AVAudioApplication.shared.recordPermission
        if currentPermission == .denied {
            throw AudioServiceError.permissionDenied
        } else if currentPermission == .undetermined {
            let permitted = await AVAudioApplication.requestRecordPermission()
            guard permitted else {
                throw AudioServiceError.permissionDenied
            }
        }

        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothHFP])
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
            deactivateSession()
            throw AudioServiceError.recorderCreationFailed(error)
        }

        audioRecorder.isMeteringEnabled = true
        audioRecorder.prepareToRecord()

        guard audioRecorder.record() else {
            deactivateSession()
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

        self.recorder = nil
        self.recordingURL = nil

        deactivateSession()

        return url
    }

    func currentAudioLevel() -> Float {
        guard let recorder, isCurrentlyRecording else { return 0 }
        recorder.updateMeters()
        let dB = recorder.averagePower(forChannel: 0)
        let minDB: Float = -60
        let normalized = max(0, (dB - minDB) / abs(minDB))
        return normalized
    }

    func deleteRecording(at url: URL) {
        try? FileManager.default.removeItem(at: url)
    }

    /// Stops any in-flight recording and discards its file.
    /// Dismissing a recording sheet must call this: `isCurrentlyRecording` is the
    /// only gate on `startRecording()`, so leaving it set wedges every later
    /// recording attempt app-wide (and leaves the mic live).
    func cancelRecording() async {
        autoStopHandler = nil
        if let url = await stopRecording() {
            deleteRecording(at: url)
        }
    }

    func setOnAutoStop(_ handler: (@Sendable (URL) async -> Void)?) {
        autoStopHandler = handler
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
            if let url = await service.stopRecording() {
                await service.autoStopHandler?(url)
            }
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
                    if let url = await service.stopRecording() {
                        await service.autoStopHandler?(url)
                    }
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
