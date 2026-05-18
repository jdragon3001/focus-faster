import SwiftUI

struct VoiceCommandButton: View {
    @State private var phase: VoiceCommandPhase = .idle
    @State private var recordingDuration: TimeInterval = 0
    @State private var summaryText: String = ""
    @State private var errorText: String = ""
    @State private var durationTimer: Timer?
    @State private var dismissTask: Task<Void, Never>?

    @Binding var autoStart: Bool
    let onDataRefresh: () async -> Void

    var body: some View {
        Button {
            handleTap()
        } label: {
            buttonContent
        }
        .disabled(phase == .transcribing)
        .animation(.spring(duration: 0.3), value: phase)
        .onChange(of: autoStart) { _, shouldStart in
            if shouldStart, phase == .idle {
                autoStart = false
                startRecording()
            }
        }
    }

    // MARK: - Button Content

    @ViewBuilder
    private var buttonContent: some View {
        switch phase {
        case .idle:
            idleContent
        case .recording:
            recordingContent
        case .transcribing:
            transcribingContent
        case .done:
            doneContent
        case .warning:
            warningContent
        case .error:
            errorContent
        }
    }

    @ViewBuilder
    private var idleContent: some View {
        Image(systemName: "mic.fill")
            .font(.system(size: 18, weight: .medium))
            .foregroundStyle(FocusColor.textOnAccent)
            .frame(width: 52, height: 52)
            .background(FocusColor.accentBlue)
            .clipShape(Circle())
    }

    @ViewBuilder
    private var recordingContent: some View {
        HStack(spacing: FocusSpacing.sm) {
            Image(systemName: "stop.fill")
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(FocusColor.textOnAccent)

            Text(formatDuration(recordingDuration))
                .font(FocusFont.mono(13))
                .foregroundStyle(FocusColor.textOnAccent)
        }
        .padding(.horizontal, FocusSpacing.lg)
        .frame(height: 52)
        .background(FocusColor.accentRose)
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.lg))
    }

    @ViewBuilder
    private var transcribingContent: some View {
        ProgressView()
            .tint(FocusColor.textOnAccent)
            .frame(width: 52, height: 52)
            .background(FocusColor.accentBlue.opacity(0.8))
            .clipShape(Circle())
    }

    @ViewBuilder
    private var doneContent: some View {
        HStack(spacing: FocusSpacing.sm) {
            Image(systemName: "checkmark")
                .font(.system(size: 14, weight: .bold))
                .foregroundStyle(FocusColor.textOnAccent)

            if !summaryText.isEmpty {
                Text(summaryText)
                    .font(FocusFont.caption(12))
                    .foregroundStyle(FocusColor.textOnAccent)
                    .lineLimit(1)
            }
        }
        .padding(.horizontal, FocusSpacing.lg)
        .frame(height: 44)
        .background(FocusColor.accentGreen)
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.lg))
    }

    @ViewBuilder
    private var warningContent: some View {
        HStack(spacing: FocusSpacing.sm) {
            Image(systemName: "exclamationmark.circle.fill")
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(FocusColor.textOnAccent)

            if !summaryText.isEmpty {
                Text(summaryText)
                    .font(FocusFont.caption(12))
                    .foregroundStyle(FocusColor.textOnAccent)
                    .lineLimit(1)
            } else {
                Text("Not recognized")
                    .font(FocusFont.caption(12))
                    .foregroundStyle(FocusColor.textOnAccent)
                    .lineLimit(1)
            }
        }
        .padding(.horizontal, FocusSpacing.lg)
        .frame(height: 44)
        .background(Color.orange)
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.lg))
    }

    @ViewBuilder
    private var errorContent: some View {
        HStack(spacing: FocusSpacing.sm) {
            Image(systemName: "exclamationmark.triangle.fill")
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(FocusColor.textOnAccent)

            Text(errorText)
                .font(FocusFont.caption(12))
                .foregroundStyle(FocusColor.textOnAccent)
                .lineLimit(1)
        }
        .padding(.horizontal, FocusSpacing.lg)
        .frame(height: 44)
        .background(FocusColor.accentRose)
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.lg))
        .onTapGesture {
            phase = .idle
        }
    }

    // MARK: - Actions

    private func handleTap() {
        switch phase {
        case .idle:
            startRecording()
        case .recording:
            stopAndProcess()
        case .done, .warning, .error:
            phase = .idle
        case .transcribing:
            break
        }
    }

    private func startRecording() {
        Task { @MainActor in
            do {
                let alreadyRecording = await AudioService.shared.isRecording
                if alreadyRecording {
                    errorText = "Recording in progress via Action Button. Stop it first."
                    phase = .error
                    scheduleDismiss()
                    return
                }

                _ = try await AudioService.shared.startRecording()

                phase = .recording
                recordingDuration = 0

                let timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in
                    Task { @MainActor in
                        self.recordingDuration += 1
                    }
                }
                durationTimer = timer
            } catch {
                errorText = error.localizedDescription
                phase = .error
                scheduleDismiss()
            }
        }
    }

    private func stopAndProcess() {
        durationTimer?.invalidate()
        durationTimer = nil
        phase = .transcribing

        Task {
            guard let audioURL = await AudioService.shared.stopRecording() else {
                errorText = "No recording available"
                phase = .error
                scheduleDismiss()
                return
            }

            do {
                let response = try await TranscriptionService.shared.voiceCommand(
                    audioURL: audioURL,
                    currentTaskId: nil,
                    currentGroupId: nil,
                    intent: nil
                )

                let summaries = try await VoiceCommandExecutor.shared.executeActions(response.actions)

                await AudioService.shared.deleteRecording(at: audioURL)

                summaryText = summaries.joined(separator: ", ")
                phase = .done

                await onDataRefresh()

                scheduleDismiss()
            } catch let error as VoiceCommandError where error.isAmbiguous {
                await AudioService.shared.deleteRecording(at: audioURL)
                summaryText = error.localizedDescription
                phase = .warning
                scheduleDismiss()
            } catch {
                await AudioService.shared.deleteRecording(at: audioURL)
                errorText = error.localizedDescription
                phase = .error
                scheduleDismiss()
            }
        }
    }

    private func scheduleDismiss() {
        dismissTask?.cancel()
        dismissTask = Task {
            try? await Task.sleep(for: .seconds(3))
            guard !Task.isCancelled else { return }
            phase = .idle
        }
    }

    // MARK: - Helpers

    private func formatDuration(_ seconds: TimeInterval) -> String {
        let mins = Int(seconds) / 60
        let secs = Int(seconds) % 60
        return String(format: "%d:%02d", mins, secs)
    }
}

enum VoiceCommandPhase: Equatable {
    case idle
    case recording
    case transcribing
    case done
    case warning
    case error
}
