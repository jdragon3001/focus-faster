import SwiftUI

struct TaskDetailView: View {
    let taskId: UUID
    @State private var viewModel = TaskDetailViewModel()
    @State private var timerRefresh = Date()
    @State private var showVoiceLog = false
    @State private var voiceLogVM = VoiceLogViewModel()
    private let timerTick = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    var body: some View {
        Group {
            if viewModel.isLoading, viewModel.task == nil {
                loadingState
            } else if let task = viewModel.task {
                taskContent(task)
            } else {
                errorState
            }
        }
        .background(FocusColor.bgApp.ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(FocusColor.bgApp, for: .navigationBar)
        .toolbarColorScheme(.dark, for: .navigationBar)
        .toolbar {
            ToolbarItem(placement: .principal) {
                Text(viewModel.task?.title ?? "")
                    .font(FocusFont.heading(15))
                    .foregroundStyle(FocusColor.textPrimary)
                    .lineLimit(1)
            }
        }
        .task {
            await viewModel.loadTaskDetail(id: taskId)
        }
        .onChange(of: taskId) { _, newId in
            Task { await viewModel.loadTaskDetail(id: newId) }
        }
        .onReceive(timerTick) { _ in
            if viewModel.hasActiveSession {
                timerRefresh = Date()
            }
        }
        .sheet(isPresented: $showVoiceLog) {
            if let session = viewModel.activeSession {
                VoiceLogSheet(
                    viewModel: voiceLogVM,
                    taskId: taskId,
                    sessionId: session.id
                )
            }
        }
    }

    // MARK: - Task Content

    @ViewBuilder
    private func taskContent(_ task: FocusTask) -> some View {
        ZStack(alignment: .bottom) {
            ScrollView {
                VStack(alignment: .leading, spacing: FocusSpacing.lg) {
                    // Title section
                    titleSection(task)

                    // Timer
                    TimerDisplay(
                        sessionDuration: viewModel.hasActiveSession
                            ? Date().timeIntervalSince(viewModel.activeSession!.startedAt)
                            : 0,
                        totalDuration: computeTotalDuration(),
                        isActive: viewModel.hasActiveSession
                    )
                    .id(timerRefresh)
                    .padding(.horizontal, FocusSpacing.lg)

                    // Session control
                    sessionButton(task)

                    // Error
                    if let error = viewModel.errorMessage {
                        Text(error)
                            .font(FocusFont.caption())
                            .foregroundStyle(FocusColor.accentRose)
                            .padding(.horizontal, FocusSpacing.lg)
                    }

                    // Sub-steps
                    SubStepListView(viewModel: viewModel)
                        .padding(.horizontal, FocusSpacing.lg)

                    // Log timeline
                    LogTimelineView(
                        entriesBySession: viewModel.entriesBySession,
                        taskId: taskId,
                        activeSession: viewModel.activeSession,
                        onDeleteEntry: { id in
                            await viewModel.deleteLogEntry(id: id)
                        },
                        onCreateEntry: { text in
                            await viewModel.createTextLogEntry(text: text)
                        },
                        onUpdateEntry: { id, cleanedText in
                            await viewModel.updateLogEntry(id: id, cleanedText: cleanedText)
                        },
                        onStartSession: {
                            await viewModel.startSession()
                        }
                    )
                    .padding(.horizontal, FocusSpacing.lg)

                    // Complete / Reopen
                    taskActionButton(task)

                    Spacer()
                        .frame(height: 100)
                }
                .padding(.top, FocusSpacing.md)
            }

            // Floating voice log button
            if task.isActive {
                floatingVoiceLogButton
            }
        }
    }

    // MARK: - Title

    @ViewBuilder
    private func titleSection(_ task: FocusTask) -> some View {
        VStack(alignment: .leading, spacing: FocusSpacing.sm) {
            if viewModel.isEditingTitle {
                TextField("Task title", text: $viewModel.editingTitle)
                    .textFieldStyle(.plain)
                    .font(FocusFont.title(24))
                    .foregroundStyle(FocusColor.textPrimary)
                    .padding(.horizontal, FocusSpacing.lg)
                    .onSubmit {
                        Task {
                            await viewModel.updateTitle(newTitle: viewModel.editingTitle)
                        }
                    }

                HStack(spacing: FocusSpacing.md) {
                    Button("Save") {
                        Task {
                            await viewModel.updateTitle(newTitle: viewModel.editingTitle)
                        }
                    }
                    .font(FocusFont.body(14))
                    .fontWeight(.medium)
                    .foregroundStyle(FocusColor.accentBlue)

                    Button("Cancel") {
                        viewModel.isEditingTitle = false
                        viewModel.editingTitle = task.title
                    }
                    .font(FocusFont.body(14))
                    .foregroundStyle(FocusColor.textMuted)
                }
                .padding(.horizontal, FocusSpacing.lg)
            } else {
                Text(task.title)
                    .font(FocusFont.title(24))
                    .foregroundStyle(FocusColor.textPrimary)
                    .padding(.horizontal, FocusSpacing.lg)
                    .onTapGesture {
                        viewModel.editingTitle = task.title
                        viewModel.isEditingTitle = true
                    }
            }

            // Task metadata
            HStack(spacing: FocusSpacing.md) {
                statusBadge(task)

                Text("Created \(task.createdAt.formatted(.relative(presentation: .named)))")
                    .font(FocusFont.caption(12))
                    .foregroundStyle(FocusColor.textMuted)
            }
            .padding(.horizontal, FocusSpacing.lg)
        }
    }

    @ViewBuilder
    private func statusBadge(_ task: FocusTask) -> some View {
        let (label, color) = task.isCompleted
            ? ("Completed", FocusColor.accentGreen)
            : ("Active", FocusColor.accentBlue)

        Text(label)
            .font(FocusFont.caption(11))
            .fontWeight(.medium)
            .foregroundStyle(color)
            .padding(.horizontal, FocusSpacing.sm + 2)
            .padding(.vertical, 3)
            .background(color.opacity(0.12))
            .clipShape(Capsule())
    }

    // MARK: - Session Button

    @ViewBuilder
    private func sessionButton(_ task: FocusTask) -> some View {
        if task.isActive {
            Button {
                Task {
                    if viewModel.hasActiveSession {
                        await viewModel.endSession()
                    } else {
                        await viewModel.startSession()
                    }
                }
            } label: {
                HStack(spacing: FocusSpacing.sm) {
                    Image(
                        systemName: viewModel.hasActiveSession
                            ? "stop.fill"
                            : "play.fill"
                    )
                    .font(.system(size: 12))

                    Text(viewModel.hasActiveSession ? "End Session" : "Start Session")
                        .font(FocusFont.heading(14))
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, FocusSpacing.md)
                .background(
                    viewModel.hasActiveSession
                        ? FocusColor.accentRose
                        : FocusColor.accentBlue
                )
                .foregroundStyle(FocusColor.bgApp)
                .clipShape(RoundedRectangle(cornerRadius: FocusRadius.lg))
            }
            .padding(.horizontal, FocusSpacing.lg)
        }
    }

    // MARK: - Floating Voice Log Button

    @ViewBuilder
    private var floatingVoiceLogButton: some View {
        Button {
            Task {
                if !viewModel.hasActiveSession {
                    await viewModel.startSession()
                }
                guard viewModel.activeSession != nil else { return }
                voiceLogVM.taskTitle = viewModel.task?.title ?? ""
                showVoiceLog = true
            }
        } label: {
            HStack(spacing: FocusSpacing.sm) {
                Image(systemName: "mic.fill")
                    .font(.system(size: 14, weight: .medium))

                Text("Log Update")
                    .font(FocusFont.heading(14))
            }
            .foregroundStyle(.white)
            .padding(.horizontal, FocusSpacing.xl)
            .padding(.vertical, FocusSpacing.md)
            .background(FocusColor.accentPurple)
            .clipShape(Capsule())
            .shadow(color: FocusColor.accentPurple.opacity(0.4), radius: 12, y: 6)
        }
        .padding(.bottom, FocusSpacing.xl)
    }

    // MARK: - Task Action

    @ViewBuilder
    private func taskActionButton(_ task: FocusTask) -> some View {
        Button {
            Task {
                if task.isCompleted {
                    await viewModel.reopenTask()
                } else {
                    await viewModel.completeTask()
                }
            }
        } label: {
            HStack(spacing: FocusSpacing.sm) {
                Image(
                    systemName: task.isCompleted
                        ? "arrow.uturn.backward"
                        : "checkmark.circle"
                )
                .font(.system(size: 14))

                Text(task.isCompleted ? "Reopen Task" : "Mark Complete")
                    .font(FocusFont.heading(14))
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, FocusSpacing.md)
            .background(FocusColor.bgPrimary)
            .foregroundStyle(
                task.isCompleted
                    ? FocusColor.accentAmber
                    : FocusColor.accentGreen
            )
            .clipShape(RoundedRectangle(cornerRadius: FocusRadius.lg))
            .overlay(
                RoundedRectangle(cornerRadius: FocusRadius.lg)
                    .stroke(FocusColor.border.opacity(0.5), lineWidth: 1)
            )
        }
        .padding(.horizontal, FocusSpacing.lg)
    }

    // MARK: - States

    @ViewBuilder
    private var loadingState: some View {
        VStack {
            Spacer()
            ProgressView()
                .tint(FocusColor.accentBlue)
            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    @ViewBuilder
    private var errorState: some View {
        VStack(spacing: FocusSpacing.md) {
            Image(systemName: "exclamationmark.triangle")
                .font(.system(size: 32, weight: .light))
                .foregroundStyle(FocusColor.textMuted)

            Text("Task not found")
                .font(FocusFont.heading())
                .foregroundStyle(FocusColor.textSecondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    // MARK: - Helpers

    private func computeTotalDuration() -> TimeInterval {
        viewModel.sessions.reduce(0) { total, session in
            let end = session.endedAt ?? Date()
            return total + end.timeIntervalSince(session.startedAt)
        }
    }
}
