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

    private let maxDuration: TimeInterval = 300 // 5 minutes hard stop

    var isRecording: Bool { isCurrentlyRecording }

    private var activeSampleRate: Double = 48000

    private func recorderSettings() -> [String: Any] {
        [
            AVFormatIDKey: Int(kAudioFormatLinearPCM),
            AVSampleRateKey: activeSampleRate,
            AVNumberOfChannelsKey: 1,
            AVLinearPCMBitDepthKey: 16,
            AVLinearPCMIsFloatKey: false
        ]
    }

    private init() {}

    func startRecording() async throws -> URL {
        guard !isCurrentlyRecording else {
            throw AudioServiceError.alreadyRecording
        }

        let currentPermission = AVAudioApplication.shared.recordPermission
        NSLog("[AudioService] mic permission: %d", currentPermission.rawValue)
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
            try session.setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers, .allowBluetooth])
            NSLog("[AudioService] category set")
            try session.setActive(true)
            activeSampleRate = session.sampleRate
            NSLog("[AudioService] session active — input: %@, route: %@, sampleRate: %.0f",
                  session.isInputAvailable ? "yes" : "no",
                  session.currentRoute.inputs.map(\.portType.rawValue).joined(separator: ","),
                  session.sampleRate)
        } catch {
            NSLog("[AudioService] session error: %@", "\(error)")
            throw AudioServiceError.sessionConfigurationFailed(error)
        }

        let fileURL = makeRecordingURL()
        self.recordingURL = fileURL
        NSLog("[AudioService] file: %@", fileURL.path)

        let audioRecorder: AVAudioRecorder
        do {
            audioRecorder = try AVAudioRecorder(url: fileURL, settings: recorderSettings())
            NSLog("[AudioService] recorder created, format: %@", "\(audioRecorder.format)")
        } catch {
            NSLog("[AudioService] recorder init error: %@", "\(error)")
            deactivateSession()
            throw AudioServiceError.recorderCreationFailed(error)
        }

        let prepared = audioRecorder.prepareToRecord()
        NSLog("[AudioService] prepareToRecord: %@", prepared ? "yes" : "no")

        guard audioRecorder.record() else {
            NSLog("[AudioService] record() returned false — isRecording: %@", audioRecorder.isRecording ? "yes" : "no")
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
        // averagePower returns dB from -160 to 0; normalize to 0...1
        let dB = recorder.averagePower(forChannel: 0)
        let minDB: Float = -60
        let normalized = max(0, (dB - minDB) / abs(minDB))
        return normalized
    }

    func deleteRecording(at url: URL) {
        try? FileManager.default.removeItem(at: url)
    }

    func setOnAutoStop(_ handler: (@Sendable (URL) async -> Void)?) {
        autoStopHandler = handler
    }

    // MARK: - Private

    private func makeRecordingURL() -> URL {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("focus_recordings", isDirectory: true)
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)

        let filename = "recording_\(UUID().uuidString).wav"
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
