import SwiftUI

struct DashboardView: View {
    @Environment(FocusNavigationManager.self) private var navigationManager
    @State private var viewModel = DashboardViewModel()
    @State private var showNewTask = false
    @State private var showVoiceLog = false
    @State private var voiceLogVM = VoiceLogViewModel()
    @State private var voiceLogTaskId: UUID?
    @State private var voiceLogSessionId: UUID?
    @State private var navigationPath = NavigationPath()
    @State private var showSessionRestartAlert = false
    @State private var pendingNewTaskTitle: String?
    @State private var showReports = false
    @State private var showSettings = false

    var body: some View {
        NavigationStack(path: $navigationPath) {
            ZStack(alignment: .bottom) {
                FocusColor.bgApp.ignoresSafeArea()

                VStack(spacing: 0) {
                    header
                    groupPicker
                    statusPicker
                    searchBar
                    taskList
                }

                VoiceCommandButton {
                    await viewModel.loadAll()
                }
                .padding(.bottom, FocusSpacing.lg)
            }
            .navigationBarHidden(true)
            .navigationDestination(for: UUID.self) { taskId in
                TaskDetailView(taskId: taskId)
            }
        }
        .sheet(isPresented: $showNewTask, onDismiss: { pendingNewTaskTitle = nil }) {
            NewTaskSheet(
                initialTitle: pendingNewTaskTitle,
                onTaskCreated: { task in
                    viewModel.setCurrentTask(id: task.id)
                    navigationPath.append(task.id)
                    Task { await viewModel.loadTasks() }
                }
            )
            .presentationDetents([.large])
            .presentationBackground(FocusColor.bgApp)
        }
        .sheet(isPresented: $showVoiceLog) {
            if let taskId = voiceLogTaskId, let sessionId = voiceLogSessionId {
                VoiceLogSheet(viewModel: voiceLogVM, taskId: taskId, sessionId: sessionId)
            }
        }
        .sheet(isPresented: $showReports) {
            ReportsView()
                .presentationDetents([.large])
                .presentationBackground(FocusColor.bgApp)
        }
        .sheet(isPresented: $showSettings) {
            SettingsView()
                .presentationDetents([.large])
                .presentationBackground(FocusColor.bgApp)
        }
        .alert("Session Restarted", isPresented: $showSessionRestartAlert) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("Your previous session expired while the app was in the background. A new session has been started automatically.")
        }
        .onReceive(NotificationCenter.default.publisher(for: .sessionRestarted)) { _ in
            showSessionRestartAlert = true
        }
        .task { await viewModel.loadAll() }
        .onChange(of: navigationManager.selectedTaskId) { _, id in
            if let id { navigationPath.append(id); navigationManager.selectedTaskId = nil }
        }
        .onChange(of: navigationManager.showNewTask) { _, show in
            if show {
                pendingNewTaskTitle = navigationManager.pendingNewTaskTitle
                navigationManager.pendingNewTaskTitle = nil
                showNewTask = true
                navigationManager.showNewTask = false
            }
        }
        .onChange(of: navigationManager.showVoiceLog) { _, show in
            if show {
                navigationManager.showVoiceLog = false
                Task { await prepareAndShowVoiceLog() }
            }
        }
    }

    // MARK: - Header

    private var header: some View {
        HStack {
            Text("Focus")
                .font(.system(size: 28, weight: .bold))
                .foregroundStyle(FocusColor.textPrimary)

            Spacer()

            Button { showReports = true } label: {
                Image(systemName: "chart.bar")
                    .font(.system(size: 18))
                    .foregroundStyle(FocusColor.textSecondary)
            }

            Button { showSettings = true } label: {
                Image(systemName: "gearshape")
                    .font(.system(size: 18))
                    .foregroundStyle(FocusColor.textSecondary)
            }

            Button { showNewTask = true } label: {
                Image(systemName: "plus.circle.fill")
                    .font(.system(size: 24))
                    .foregroundStyle(FocusColor.accentBlue)
            }
            .accessibilityLabel("New task")
        }
        .padding(.horizontal, 20)
        .padding(.top, 8)
        .padding(.bottom, 12)
    }

    // MARK: - Group Picker

    private var groupPicker: some View {
        Group {
            if !viewModel.groups.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        groupPill(name: "All", id: nil, color: FocusColor.accentBlue)
                        ForEach(viewModel.groups) { group in
                            groupPill(name: group.name, id: group.id, color: FocusColor.groupColor(from: group.color))
                        }
                    }
                    .padding(.horizontal, 20)
                }
                .padding(.bottom, 8)
            }
        }
    }

    private func groupPill(name: String, id: UUID?, color: Color) -> some View {
        let isSelected = viewModel.activeGroupId == id
        return Button {
            viewModel.setGroupFilter(id)
        } label: {
            Text(name)
                .font(.system(size: 13, weight: isSelected ? .semibold : .regular))
                .foregroundStyle(isSelected ? .black : color)
                .padding(.horizontal, 14)
                .padding(.vertical, 7)
                .background(isSelected ? color : color.opacity(0.15))
                .clipShape(Capsule())
        }
    }

    // MARK: - Status Picker

    private var statusPicker: some View {
        HStack(spacing: 0) {
            statusButton("Active", "active")
            statusButton("Done", "completed")
            statusButton("All", "all")
        }
        .padding(3)
        .background(FocusColor.bgSecondary)
        .clipShape(RoundedRectangle(cornerRadius: 10))
        .padding(.horizontal, 20)
        .padding(.bottom, 8)
    }

    private func statusButton(_ label: String, _ value: String) -> some View {
        let isSelected = viewModel.statusFilter == value
        return Button {
            viewModel.setStatusFilter(value)
        } label: {
            Text(label)
                .font(.system(size: 13, weight: isSelected ? .medium : .regular))
                .foregroundStyle(isSelected ? FocusColor.textPrimary : FocusColor.textMuted)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 8)
                .background(isSelected ? FocusColor.bgTertiary : Color.clear)
                .clipShape(RoundedRectangle(cornerRadius: 8))
        }
    }

    // MARK: - Search

    private var searchBar: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 14))
                .foregroundStyle(FocusColor.textMuted)
            TextField("Search tasks", text: $viewModel.searchQuery)
                .textFieldStyle(.plain)
                .font(.system(size: 15))
                .foregroundStyle(FocusColor.textPrimary)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(FocusColor.bgSecondary)
        .clipShape(RoundedRectangle(cornerRadius: 10))
        .padding(.horizontal, 20)
        .padding(.bottom, 8)
    }

    // MARK: - Task List

    private var taskList: some View {
        TaskListView(viewModel: viewModel) { taskId in
            viewModel.setCurrentTask(id: taskId)
            navigationPath.append(taskId)
        }
    }

    // MARK: - Voice Log

    private func prepareAndShowVoiceLog() async {
        let taskId: UUID? = navigationManager.selectedTaskId
            ?? (SharedDefaults.shared.currentTaskId.flatMap { UUID(uuidString: $0) })
            ?? viewModel.activeTasks.first?.id

        guard let taskId else { return }

        do {
            let sessions = try await SessionRepository.shared.fetchSessions(taskId: taskId)
            let activeSession = sessions.first(where: { $0.endedAt == nil })
            let session: FocusSession
            if let activeSession {
                session = activeSession
            } else {
                session = try await SessionRepository.shared.startSession(taskId: taskId)
            }
            let task = try await TaskRepository.shared.fetchTask(id: taskId)

            voiceLogVM.reset()
            voiceLogVM.taskTitle = task?.title ?? ""
            voiceLogTaskId = taskId
            voiceLogSessionId = session.id
            showVoiceLog = true
        } catch {}
    }
}
