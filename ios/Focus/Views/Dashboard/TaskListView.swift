import SwiftUI

struct TaskListView: View {
    @Bindable var viewModel: DashboardViewModel
    let onTaskTap: (UUID) -> Void

    @State private var pendingDeleteTask: FocusTask?

    var body: some View {
        List {
            if viewModel.filteredTasks.isEmpty {
                emptyState
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                    .listRowInsets(EdgeInsets())
            } else {
                ForEach(groupedTasks, id: \.label) { group in
                    Section {
                        ForEach(group.tasks) { task in
                            TaskRowView(
                                task: task,
                                groupColor: FocusColor.groupColor(
                                    from: viewModel.groupForTask(task)?.color
                                )
                            )
                            .listRowBackground(Color.clear)
                            .listRowSeparator(.hidden)
                            .listRowInsets(EdgeInsets(
                                top: 2, leading: FocusSpacing.sm,
                                bottom: 2, trailing: FocusSpacing.sm
                            ))
                            .contentShape(Rectangle())
                            .onTapGesture {
                                onTaskTap(task.id)
                            }
                            .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                                Button(role: .destructive) {
                                    pendingDeleteTask = task
                                } label: {
                                    Label("Delete", systemImage: "trash")
                                }

                                if task.isActive {
                                    Button {
                                        Task { await viewModel.completeTask(id: task.id) }
                                    } label: {
                                        Label("Complete", systemImage: "checkmark.circle")
                                    }
                                    .tint(FocusColor.accentGreen)
                                }
                            }
                        }
                    } header: {
                        Text(group.label)
                            .font(FocusFont.caption(11))
                            .foregroundStyle(FocusColor.textMuted)
                            .textCase(.uppercase)
                            .listRowInsets(EdgeInsets(
                                top: FocusSpacing.sm, leading: FocusSpacing.lg,
                                bottom: FocusSpacing.xs, trailing: FocusSpacing.lg
                            ))
                    }
                }
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background(FocusColor.bgApp)
        .refreshable {
            await viewModel.loadTasks()
        }
        .alert(
            "Delete task?",
            isPresented: Binding(
                get: { pendingDeleteTask != nil },
                set: { if !$0 { pendingDeleteTask = nil } }
            ),
            presenting: pendingDeleteTask
        ) { task in
            Button("Cancel", role: .cancel) { pendingDeleteTask = nil }
            Button("Delete", role: .destructive) {
                Task { await viewModel.deleteTask(id: task.id) }
                pendingDeleteTask = nil
            }
        } message: { task in
            Text("\"\(task.title)\" and its sub-steps and voice log entries will be deleted. This cannot be undone.")
        }
    }

    // MARK: - Date Grouping

    private var groupedTasks: [TaskDateGroup] {
        let calendar = Calendar.current
        let now = Date()
        let today = calendar.startOfDay(for: now)
        let yesterday = calendar.date(byAdding: .day, value: -1, to: today)!

        var groups: [String: [FocusTask]] = [:]
        var groupOrder: [String] = []

        for task in viewModel.filteredTasks {
            let taskDay = calendar.startOfDay(for: task.createdAt)
            let label: String

            if taskDay == today {
                label = "Today"
            } else if taskDay == yesterday {
                label = "Yesterday"
            } else {
                label = task.createdAt.formatted(
                    .dateTime.weekday(.abbreviated).month(.abbreviated).day()
                )
            }

            if groups[label] == nil {
                groups[label] = []
                groupOrder.append(label)
            }
            groups[label]?.append(task)
        }

        return groupOrder.compactMap { label in
            guard let tasks = groups[label] else { return nil }
            let sorted = tasks.sorted { $0.createdAt > $1.createdAt }
            return TaskDateGroup(label: label, tasks: sorted)
        }
    }

    @ViewBuilder
    private var emptyState: some View {
        VStack(spacing: FocusSpacing.lg) {
            Spacer()
                .frame(height: 80)

            Image(systemName: "tray")
                .font(.system(size: 40, weight: .ultraLight))
                .foregroundStyle(FocusColor.textMuted.opacity(0.5))

            VStack(spacing: FocusSpacing.sm) {
                Text(viewModel.statusFilter == "active" ? "No tasks yet" : "No completed tasks")
                    .font(FocusFont.heading(17))
                    .foregroundStyle(FocusColor.textSecondary)

                Text("Tap + to create your first task")
                    .font(FocusFont.body(14))
                    .foregroundStyle(FocusColor.textMuted)
            }

            Spacer()
        }
        .frame(maxWidth: .infinity)
    }
}

// MARK: - Supporting Types

private struct TaskDateGroup: Hashable {
    let label: String
    let tasks: [FocusTask]
}
