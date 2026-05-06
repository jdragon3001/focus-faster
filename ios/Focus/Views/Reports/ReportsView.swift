import SwiftUI

struct ReportsView: View {
    @State private var viewModel = ReportsViewModel()
    @State private var groups: [FocusGroup] = []

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: FocusSpacing.xl) {
                    // Date preset picker
                    datePresetPicker

                    // Group filter
                    if !groups.isEmpty {
                        groupFilterPicker
                    }

                    // Stats header
                    if !viewModel.completedTasks.isEmpty {
                        statsHeader
                    }

                    // AI Summary
                    summaryCard

                    // Completed tasks list
                    completedTasksList

                    Spacer()
                        .frame(height: FocusSpacing.xxl)
                }
                .padding(.top, FocusSpacing.lg)
            }
            .background(FocusColor.bgApp.ignoresSafeArea())
            .navigationTitle("Reports")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(FocusColor.bgApp, for: .navigationBar)
            .toolbarColorScheme(.dark, for: .navigationBar)
            .refreshable {
                await viewModel.loadReport()
            }
            .task {
                await loadGroups()
                await viewModel.loadReport()
            }
            .onChange(of: viewModel.datePreset) { _, _ in
                Task { await viewModel.loadReport() }
            }
            .onChange(of: viewModel.groupFilter) { _, _ in
                Task { await viewModel.loadReport() }
            }
        }
    }

    // MARK: - Date Preset Picker

    @ViewBuilder
    private var datePresetPicker: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: FocusSpacing.sm) {
                ForEach(DatePreset.allCases) { preset in
                    let isSelected = viewModel.datePreset == preset
                    Button {
                        viewModel.datePreset = preset
                    } label: {
                        Text(preset.rawValue)
                            .font(FocusFont.caption(13))
                            .fontWeight(isSelected ? .semibold : .regular)
                            .foregroundStyle(
                                isSelected ? FocusColor.bgApp : FocusColor.accentBlue
                            )
                            .padding(.horizontal, FocusSpacing.md)
                            .padding(.vertical, FocusSpacing.sm)
                            .background(
                                isSelected
                                    ? FocusColor.accentBlue
                                    : FocusColor.accentBlue.opacity(0.1)
                            )
                            .clipShape(Capsule())
                    }
                    .accessibilityLabel("Filter by \(preset.rawValue)")
                }
            }
            .padding(.horizontal, FocusSpacing.lg)
        }
    }

    // MARK: - Group Filter

    @ViewBuilder
    private var groupFilterPicker: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: FocusSpacing.sm) {
                groupFilterPill(name: "All Groups", id: nil, color: FocusColor.textSecondary)

                ForEach(groups) { group in
                    groupFilterPill(
                        name: group.name,
                        id: group.id,
                        color: FocusColor.groupColor(from: group.color)
                    )
                }
            }
            .padding(.horizontal, FocusSpacing.lg)
        }
    }

    private func groupFilterPill(name: String, id: UUID?, color: Color) -> some View {
        let isSelected = viewModel.groupFilter == id
        return Button {
            viewModel.groupFilter = id
        } label: {
            HStack(spacing: FocusSpacing.xs) {
                if id != nil {
                    Circle()
                        .fill(color)
                        .frame(width: 6, height: 6)
                }
                Text(name)
                    .font(FocusFont.caption(12))
                    .foregroundStyle(
                        isSelected ? FocusColor.bgApp : FocusColor.textSecondary
                    )
            }
            .padding(.horizontal, FocusSpacing.md)
            .padding(.vertical, FocusSpacing.sm)
            .background(
                isSelected
                    ? FocusColor.bgTertiary
                    : Color.clear
            )
            .clipShape(Capsule())
            .overlay(
                Capsule()
                    .stroke(FocusColor.border.opacity(isSelected ? 0 : 0.5), lineWidth: 1)
            )
        }
        .accessibilityLabel("Filter by group \(name)")
    }

    // MARK: - Stats Header

    @ViewBuilder
    private var statsHeader: some View {
        HStack(spacing: FocusSpacing.md) {
            statCard(
                label: "Tasks",
                value: "\(viewModel.completedTasks.count)",
                icon: "checkmark.circle.fill",
                color: FocusColor.accentGreen
            )

            statCard(
                label: "Time",
                value: viewModel.formattedTotalTime,
                icon: "clock.fill",
                color: FocusColor.accentBlue
            )
        }
        .padding(.horizontal, FocusSpacing.lg)
    }

    private func statCard(label: String, value: String, icon: String, color: Color) -> some View {
        HStack(spacing: FocusSpacing.md) {
            Image(systemName: icon)
                .font(.system(size: 20))
                .foregroundStyle(color)

            VStack(alignment: .leading, spacing: 2) {
                Text(value)
                    .font(FocusFont.title(22))
                    .foregroundStyle(FocusColor.textPrimary)
                Text(label)
                    .font(FocusFont.caption(11))
                    .foregroundStyle(FocusColor.textMuted)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(FocusSpacing.lg)
        .background(FocusColor.bgPrimary)
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.md))
    }

    // MARK: - AI Summary

    @ViewBuilder
    private var summaryCard: some View {
        if viewModel.isSummaryLoading {
            HStack(spacing: FocusSpacing.md) {
                ProgressView()
                    .tint(FocusColor.accentPurple)
                Text("Generating summary...")
                    .font(FocusFont.caption(13))
                    .foregroundStyle(FocusColor.textMuted)
            }
            .frame(maxWidth: .infinity)
            .padding(FocusSpacing.lg)
            .background(FocusColor.accentPurple.opacity(0.06))
            .clipShape(RoundedRectangle(cornerRadius: FocusRadius.md))
            .padding(.horizontal, FocusSpacing.lg)
        } else if let summary = viewModel.summary {
            VStack(alignment: .leading, spacing: FocusSpacing.sm) {
                HStack(spacing: FocusSpacing.sm) {
                    Image(systemName: "sparkles")
                        .font(.system(size: 12))
                        .foregroundStyle(FocusColor.accentPurple)
                    Text("AI Summary")
                        .font(FocusFont.caption(11))
                        .fontWeight(.medium)
                        .foregroundStyle(FocusColor.accentPurple)
                }

                Text(summary)
                    .font(FocusFont.body(14))
                    .italic()
                    .foregroundStyle(FocusColor.textSecondary)
                    .lineSpacing(4)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(FocusSpacing.lg)
            .background(FocusColor.accentPurple.opacity(0.06))
            .clipShape(RoundedRectangle(cornerRadius: FocusRadius.md))
            .overlay(
                RoundedRectangle(cornerRadius: FocusRadius.md)
                    .stroke(FocusColor.accentPurple.opacity(0.15), lineWidth: 1)
            )
            .padding(.horizontal, FocusSpacing.lg)
        }
    }

    // MARK: - Completed Tasks

    @ViewBuilder
    private var completedTasksList: some View {
        if viewModel.isLoading {
            VStack {
                ProgressView()
                    .tint(FocusColor.accentBlue)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, FocusSpacing.xxl)
        } else if viewModel.completedTasks.isEmpty {
            EmptyStateView(
                icon: "checkmark.circle",
                title: "No completed tasks",
                subtitle: "Tasks you complete during this period will appear here"
            )
            .padding(.top, FocusSpacing.xxl)
        } else {
            VStack(alignment: .leading, spacing: FocusSpacing.sm) {
                Text("Completed Tasks")
                    .font(FocusFont.heading(14))
                    .foregroundStyle(FocusColor.textSecondary)
                    .padding(.horizontal, FocusSpacing.lg)

                ForEach(viewModel.completedTasks) { task in
                    completedTaskRow(task)
                }
            }
        }
    }

    private func completedTaskRow(_ task: FocusTask) -> some View {
        let duration = viewModel.sessionDuration(for: task)
        return HStack(spacing: FocusSpacing.md) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 16))
                .foregroundStyle(FocusColor.accentGreen.opacity(0.7))

            VStack(alignment: .leading, spacing: 2) {
                Text(task.title)
                    .font(FocusFont.body(14))
                    .foregroundStyle(FocusColor.textPrimary)
                    .lineLimit(1)

                if let endedAt = task.endedAt {
                    Text(endedAt.formatted(.relative(presentation: .named)))
                        .font(FocusFont.caption(11))
                        .foregroundStyle(FocusColor.textMuted.opacity(0.7))
                }
            }

            Spacer()

            if duration > 0 {
                Text(formatDuration(duration))
                    .font(FocusFont.mono(12))
                    .foregroundStyle(FocusColor.textMuted)
            }
        }
        .padding(.horizontal, FocusSpacing.lg)
        .padding(.vertical, FocusSpacing.md)
        .background(FocusColor.bgPrimary)
    }

    // MARK: - Helpers

    private func formatDuration(_ minutes: Int) -> String {
        let hours = minutes / 60
        let mins = minutes % 60
        if hours > 0 {
            return "\(hours)h \(mins)m"
        }
        return "\(mins)m"
    }

    private func loadGroups() async {
        do {
            groups = try await GroupRepository.shared.fetchGroups()
        } catch {
            // Non-critical
        }
    }
}
