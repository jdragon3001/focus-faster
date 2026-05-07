import SwiftUI

struct TaskDetailView: View {
    let taskId: UUID
    @State private var viewModel = TaskDetailViewModel()
    @State private var showVoiceLog = false
    @State private var voiceLogVM = VoiceLogViewModel()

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
                    titleSection(task)

                    if let error = viewModel.errorMessage {
                        Text(error)
                            .font(FocusFont.caption())
                            .foregroundStyle(FocusColor.accentRose)
                            .padding(.horizontal, FocusSpacing.lg)
                    }

                    SubStepListView(viewModel: viewModel)
                        .padding(.horizontal, FocusSpacing.lg)

                    LogTimelineView(
                        logEntries: viewModel.logEntries.sorted { $0.createdAt < $1.createdAt },
                        sessions: viewModel.sessions,
                        onDeleteEntry: { id in
                            await viewModel.deleteLogEntry(id: id)
                        },
                        onCreateEntry: { text in
                            await viewModel.createTextLogEntry(text: text)
                        },
                        onUpdateEntry: { id, cleanedText in
                            await viewModel.updateLogEntry(id: id, cleanedText: cleanedText)
                        }
                    )
                    .padding(.horizontal, FocusSpacing.lg)

                    taskActionButton(task)

                    Spacer()
                        .frame(height: 100)
                }
                .padding(.top, FocusSpacing.md)
            }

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

            HStack(spacing: FocusSpacing.md) {
                if let group = viewModel.group {
                    groupTag(group)
                }

                statusBadge(task)

                Text("Created \(task.createdAt.formatted(.relative(presentation: .named)))")
                    .font(FocusFont.caption(12))
                    .foregroundStyle(FocusColor.textMuted)
            }
            .padding(.horizontal, FocusSpacing.lg)
        }
    }

    @ViewBuilder
    private func groupTag(_ group: FocusGroup) -> some View {
        Menu {
            ForEach(viewModel.allGroups) { g in
                Button {
                    Task { await viewModel.changeGroup(to: g.id) }
                } label: {
                    HStack {
                        Text(g.name)
                        if g.id == group.id {
                            Image(systemName: "checkmark")
                        }
                    }
                }
            }
        } label: {
            HStack(spacing: FocusSpacing.xs) {
                Circle()
                    .fill(FocusColor.groupColor(from: group.color))
                    .frame(width: 6, height: 6)
                Text(group.name)
                    .font(FocusFont.caption(11))
                    .fontWeight(.medium)
                    .foregroundStyle(FocusColor.groupColor(from: group.color))
                Image(systemName: "chevron.down")
                    .font(.system(size: 8, weight: .bold))
                    .foregroundStyle(FocusColor.groupColor(from: group.color).opacity(0.6))
            }
            .padding(.horizontal, FocusSpacing.sm + 2)
            .padding(.vertical, 3)
            .background(FocusColor.groupColor(from: group.color).opacity(0.12))
            .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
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
            .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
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
            .foregroundStyle(FocusColor.textOnAccent)
            .padding(.horizontal, FocusSpacing.xl)
            .padding(.vertical, FocusSpacing.md)
            .background(FocusColor.accentPurple)
            .clipShape(RoundedRectangle(cornerRadius: FocusRadius.md))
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
}
