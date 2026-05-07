import SwiftUI

struct VoiceLogSheet: View {
    @Bindable var viewModel: VoiceLogViewModel
    let taskId: UUID
    let sessionId: UUID
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ZStack {
            FocusColor.bgApp.ignoresSafeArea()

            VStack(spacing: FocusSpacing.xl) {
                // Task title
                Text(viewModel.taskTitle)
                    .font(FocusFont.caption(13))
                    .foregroundStyle(FocusColor.textMuted)
                    .lineLimit(1)
                    .padding(.top, FocusSpacing.xl)

                Spacer()

                phaseContent

                Spacer()
            }
            .padding(.horizontal, FocusSpacing.xl)
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .onDisappear {
            viewModel.reset()
        }
        // Auto-dismiss is handled here on the stable root view so the task is created
        // exactly once when the phase becomes .done, rather than being re-created each
        // time SwiftUI re-renders the doneContent @ViewBuilder subtree.
        .onChange(of: viewModel.phase) { _, newPhase in
            if newPhase == .done {
                Task {
                    try? await Task.sleep(for: .seconds(1.5))
                    dismiss()
                }
            }
        }
    }

    // MARK: - Phase Content

    @ViewBuilder
    private var phaseContent: some View {
        switch viewModel.phase {
        case .idle:
            idleContent
        case .recording:
            recordingContent
        case .transcribing:
            transcribingContent
        case .done:
            doneContent
        case .error:
            errorContent
        }
    }

    // MARK: - Idle

    @ViewBuilder
    private var idleContent: some View {
        VStack(spacing: FocusSpacing.xl) {
            RecordButton(isRecording: false) {
                Task {
                    await viewModel.toggleRecording(taskId: taskId, sessionId: sessionId)
                }
            }

            Text("Tap to record an update")
                .font(FocusFont.body(15))
                .foregroundStyle(FocusColor.textSecondary)
        }
    }

    // MARK: - Recording

    @ViewBuilder
    private var recordingContent: some View {
        VStack(spacing: FocusSpacing.xl) {
            Text("Recording...")
                .font(FocusFont.heading(18))
                .foregroundStyle(FocusColor.accentBlue)

            WaveformView(audioLevel: viewModel.audioLevel)

            Text(formatDuration(viewModel.recordingDuration))
                .font(FocusFont.mono(32))
                .foregroundStyle(FocusColor.textPrimary)

            RecordButton(isRecording: true) {
                Task {
                    await viewModel.toggleRecording(taskId: taskId, sessionId: sessionId)
                }
            }
        }
    }

    // MARK: - Transcribing

    @ViewBuilder
    private var transcribingContent: some View {
        VStack(spacing: FocusSpacing.lg) {
            ProgressView()
                .tint(FocusColor.accentBlue)
                .scaleEffect(1.2)

            Text("Transcribing...")
                .font(FocusFont.heading(18))
                .foregroundStyle(FocusColor.textSecondary)
        }
    }

    // MARK: - Done

    @ViewBuilder
    private var doneContent: some View {
        VStack(spacing: FocusSpacing.lg) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 44))
                .foregroundStyle(FocusColor.accentGreen)

            Text(viewModel.transcript)
                .font(FocusFont.body(15))
                .foregroundStyle(FocusColor.textPrimary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, FocusSpacing.lg)
        }
    }

    // MARK: - Error

    @ViewBuilder
    private var errorContent: some View {
        VStack(spacing: FocusSpacing.lg) {
            Image(systemName: "exclamationmark.triangle.fill")
                .font(.system(size: 40))
                .foregroundStyle(FocusColor.accentRose)

            Text(viewModel.errorMessage ?? "An error occurred")
                .font(FocusFont.body(15))
                .foregroundStyle(FocusColor.textSecondary)
                .multilineTextAlignment(.center)

            Button {
                viewModel.reset()
            } label: {
                Text("Try Again")
                    .font(FocusFont.heading(14))
                    .foregroundStyle(FocusColor.textOnAccent)
                    .padding(.horizontal, FocusSpacing.xl)
                    .padding(.vertical, FocusSpacing.md)
                    .background(FocusColor.accentBlue)
                    .clipShape(RoundedRectangle(cornerRadius: FocusRadius.lg))
            }
        }
    }

    // MARK: - Helpers

    private func formatDuration(_ interval: TimeInterval) -> String {
        let totalSeconds = Int(max(0, interval))
        let minutes = totalSeconds / 60
        let seconds = totalSeconds % 60
        return String(format: "%d:%02d", minutes, seconds)
    }
}
