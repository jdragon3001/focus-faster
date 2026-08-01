import SwiftUI

struct NewTaskSheet: View {
    @Environment(\.dismiss) private var dismiss
    @State private var viewModel = NewTaskViewModel()
    @FocusState private var isTitleFocused: Bool
    let initialTitle: String?
    let onTaskCreated: (FocusTask) -> Void

    init(initialTitle: String? = nil, onTaskCreated: @escaping (FocusTask) -> Void) {
        self.initialTitle = initialTitle
        self.onTaskCreated = onTaskCreated
    }

    var body: some View {
        NavigationStack {
            ZStack {
                FocusColor.bgApp.ignoresSafeArea()

                ScrollView {
                    VStack(spacing: FocusSpacing.xl) {
                        // Title field
                        VStack(alignment: .leading, spacing: FocusSpacing.sm) {
                            Text("Task Title")
                                .font(FocusFont.caption(12))
                                .foregroundStyle(FocusColor.textSecondary)

                            TextField("What are you working on?", text: $viewModel.title)
                                .textFieldStyle(.plain)
                                .font(FocusFont.body(15))
                                .foregroundStyle(FocusColor.textPrimary)
                                .padding(FocusSpacing.md + 2)
                                .background(FocusColor.bgPrimary)
                                .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
                                .overlay(
                                    RoundedRectangle(cornerRadius: FocusRadius.sm)
                                        .stroke(FocusColor.border.opacity(0.5), lineWidth: 1)
                                )
                                .focused($isTitleFocused)
                        }

                        // Group selector
                        VStack(alignment: .leading, spacing: FocusSpacing.sm) {
                            Text("Group")
                                .font(FocusFont.caption(12))
                                .foregroundStyle(FocusColor.textSecondary)

                            groupSelector
                        }

                        // Sub-steps
                        SubStepInputView(
                            texts: $viewModel.subStepTexts,
                            onAdd: { viewModel.addSubStep() },
                            onRemove: { viewModel.removeSubStep(at: $0) }
                        )

                        // Voice input
                        voiceInputSection

                        // Error
                        if let error = viewModel.errorMessage {
                            Text(error)
                                .font(FocusFont.caption(13))
                                .foregroundStyle(FocusColor.accentRose)
                                .multilineTextAlignment(.center)
                        }

                        // Start Task button
                        Button {
                            Task {
                                let success = await viewModel.createTask()
                                if success, let task = viewModel.createdTask {
                                    onTaskCreated(task)
                                    dismiss()
                                }
                            }
                        } label: {
                            Group {
                                if viewModel.isCreating {
                                    ProgressView()
                                        .tint(FocusColor.textOnAccent)
                                } else {
                                    Text("Start Task")
                                        .font(FocusFont.heading(16))
                                }
                            }
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, FocusSpacing.md + 2)
                            .background(
                                viewModel.isValid
                                    ? FocusColor.accentBlue
                                    : FocusColor.bgTertiary.opacity(0.5)
                            )
                            .foregroundStyle(
                                viewModel.isValid
                                    ? FocusColor.textOnAccent
                                    : FocusColor.textMuted
                            )
                            .clipShape(RoundedRectangle(cornerRadius: FocusRadius.lg))
                        }
                        .disabled(!viewModel.isValid || viewModel.isCreating)
                    }
                    .padding(.horizontal, FocusSpacing.xl)
                    .padding(.top, FocusSpacing.lg)
                }
            }
            .navigationTitle("New Task")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(FocusColor.bgApp, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        dismiss()
                    }
                    .foregroundStyle(FocusColor.textSecondary)
                }
            }
        }
        .task {
            await viewModel.loadGroups()
            if let initialTitle, !initialTitle.isEmpty {
                viewModel.title = initialTitle
            }
            isTitleFocused = true
        }
        // Cancel and swipe-to-dismiss both land here; without it a recording
        // started in this sheet keeps running after the sheet is gone.
        .onDisappear {
            viewModel.reset()
        }
    }

    // MARK: - Voice Input

    @ViewBuilder
    private var voiceInputSection: some View {
        if viewModel.isTranscribingVoice {
            HStack(spacing: FocusSpacing.sm) {
                ProgressView()
                    .tint(FocusColor.accentBlue)
                    .scaleEffect(0.8)

                Text("Creating task from voice...")
                    .font(FocusFont.caption(13))
                    .foregroundStyle(FocusColor.textSecondary)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, FocusSpacing.md)
            .background(FocusColor.accentBlue.opacity(0.08))
            .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
        } else {
            Button {
                Task {
                    await viewModel.toggleVoiceRecording()
                    if let task = viewModel.createdTask {
                        onTaskCreated(task)
                        dismiss()
                    }
                }
            } label: {
                HStack(spacing: FocusSpacing.sm) {
                    Image(systemName: viewModel.isRecordingVoice ? "stop.circle.fill" : "mic.fill")
                        .font(.system(size: 14))
                        .foregroundStyle(
                            viewModel.isRecordingVoice
                                ? FocusColor.accentRose
                                : FocusColor.accentBlue
                        )

                    if viewModel.isRecordingVoice {
                        Text(formatVoiceDuration(viewModel.voiceRecordingDuration))
                            .font(FocusFont.mono(14))
                            .foregroundStyle(FocusColor.accentRose)
                    } else {
                        Text("Create task with voice")
                            .font(FocusFont.body(14))
                            .foregroundStyle(FocusColor.accentBlue)
                    }
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, FocusSpacing.md)
                .background(
                    viewModel.isRecordingVoice
                        ? FocusColor.accentRose.opacity(0.08)
                        : FocusColor.bgPrimary
                )
                .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
                .overlay(
                    RoundedRectangle(cornerRadius: FocusRadius.sm)
                        .stroke(
                            viewModel.isRecordingVoice
                                ? FocusColor.accentRose.opacity(0.3)
                                : FocusColor.border.opacity(0.3),
                            lineWidth: 1
                        )
                )
            }
        }
    }

    private func formatVoiceDuration(_ interval: TimeInterval) -> String {
        let totalSeconds = Int(max(0, interval))
        let minutes = totalSeconds / 60
        let seconds = totalSeconds % 60
        return String(format: "%d:%02d", minutes, seconds)
    }

    // MARK: - Group Selector

    @ViewBuilder
    private var groupSelector: some View {
        GroupPicker(
            groups: viewModel.groups,
            selectedGroupId: $viewModel.selectedGroupId,
            allLabel: "None"
        )
    }
}
