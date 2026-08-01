import SwiftUI

struct SubStepListView: View {
    @Bindable var viewModel: TaskDetailViewModel
    @State private var newStepText: String = ""
    @State private var editingStepId: UUID?
    @State private var editingStepText: String = ""
    @State private var pendingDeleteStepId: UUID?
    @FocusState private var isNewStepFocused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: FocusSpacing.sm) {
            // Header
            HStack {
                Text("Sub-steps")
                    .font(FocusFont.heading(16))
                    .foregroundStyle(FocusColor.textPrimary)

                Spacer()

                if !viewModel.subSteps.isEmpty {
                    let completed = viewModel.subSteps.filter(\.completed).count
                    let total = viewModel.subSteps.count
                    Text("\(completed)/\(total)")
                        .font(FocusFont.caption(12))
                        .foregroundStyle(FocusColor.textMuted)
                        .padding(.horizontal, FocusSpacing.sm)
                        .padding(.vertical, 2)
                        .background(FocusColor.bgTertiary.opacity(0.5))
                        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
                }
            }

            // Progress bar
            if !viewModel.subSteps.isEmpty {
                progressBar
            }

            // Steps list
            ForEach(viewModel.sortedSubSteps) { step in
                subStepRow(step)
            }

            // Add new step
            addStepRow
        }
        .padding(FocusSpacing.lg)
        .background(FocusColor.bgPrimary)
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.md))
        .alert(
            "Delete this sub-step?",
            isPresented: Binding(
                get: { pendingDeleteStepId != nil },
                set: { if !$0 { pendingDeleteStepId = nil } }
            ),
            presenting: pendingDeleteStepId
        ) { stepId in
            Button("Cancel", role: .cancel) { pendingDeleteStepId = nil }
            Button("Delete", role: .destructive) {
                Task { await viewModel.deleteSubStep(id: stepId) }
                pendingDeleteStepId = nil
            }
        } message: { _ in
            Text("This cannot be undone.")
        }
    }

    @ViewBuilder
    private var progressBar: some View {
        let completed = viewModel.subSteps.filter(\.completed).count
        let total = viewModel.subSteps.count
        let progress = total > 0 ? Double(completed) / Double(total) : 0

        GeometryReader { geo in
            ZStack(alignment: .leading) {
                RoundedRectangle(cornerRadius: 2)
                    .fill(FocusColor.bgTertiary.opacity(0.5))
                    .frame(height: 3)

                RoundedRectangle(cornerRadius: 2)
                    .fill(FocusColor.accentGreen)
                    .frame(width: geo.size.width * progress, height: 3)
                    .animation(.easeInOut(duration: 0.3), value: progress)
            }
        }
        .frame(height: 3)
        .padding(.bottom, FocusSpacing.xs)
    }

    @ViewBuilder
    private func subStepRow(_ step: SubStep) -> some View {
        HStack(spacing: FocusSpacing.md) {
            // Checkbox
            Button {
                Task { await viewModel.toggleSubStep(id: step.id) }
            } label: {
                Image(
                    systemName: step.completed
                        ? "checkmark.square.fill"
                        : "square"
                )
                .font(.system(size: 18))
                .foregroundStyle(
                    step.completed
                        ? FocusColor.accentGreen
                        : FocusColor.textMuted.opacity(0.6)
                )
            }
            .buttonStyle(.plain)

            // Text (editable on tap)
            if editingStepId == step.id {
                TextField("Step", text: $editingStepText)
                    .textFieldStyle(.plain)
                    .font(FocusFont.body())
                    .foregroundStyle(FocusColor.textPrimary)
                    .onSubmit {
                        commitStepEdit(step)
                    }
            } else {
                Text(step.text)
                    .font(FocusFont.body())
                    .foregroundStyle(
                        step.completed
                            ? FocusColor.textMuted
                            : FocusColor.textPrimary
                    )
                    .strikethrough(step.completed, color: FocusColor.textMuted.opacity(0.5))
                    .onTapGesture {
                        editingStepId = step.id
                        editingStepText = step.text
                    }
            }

            Spacer()

            // Delete
            Button {
                pendingDeleteStepId = step.id
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 10, weight: .medium))
                    .foregroundStyle(FocusColor.textMuted.opacity(0.4))
                    .padding(FocusSpacing.xs)
            }
            .buttonStyle(.plain)
        }
        .padding(.vertical, FocusSpacing.xs)
    }

    @ViewBuilder
    private var addStepRow: some View {
        HStack(spacing: FocusSpacing.md) {
            Image(systemName: "plus")
                .font(.system(size: 14))
                .foregroundStyle(FocusColor.textMuted.opacity(0.5))

            TextField("Add a step", text: $newStepText)
                .textFieldStyle(.plain)
                .font(FocusFont.body())
                .foregroundStyle(FocusColor.textPrimary)
                .focused($isNewStepFocused)
                .onSubmit {
                    guard !newStepText.trimmingCharacters(in: .whitespaces).isEmpty else { return }
                    let text = newStepText
                    newStepText = ""
                    Task { await viewModel.addSubStep(text: text) }
                    isNewStepFocused = true
                }
        }
        .padding(.vertical, FocusSpacing.xs)
        .padding(.top, FocusSpacing.xs)
    }

    private func commitStepEdit(_ step: SubStep) {
        let trimmed = editingStepText.trimmingCharacters(in: .whitespaces)
        editingStepId = nil
        guard !trimmed.isEmpty, trimmed != step.text else { return }
        Task {
            do {
                _ = try await SubStepRepository.shared.updateSubStep(
                    id: step.id,
                    text: trimmed
                )
                if let idx = viewModel.subSteps.firstIndex(where: { $0.id == step.id }) {
                    viewModel.subSteps[idx] = SubStep(
                        id: step.id,
                        userId: step.userId,
                        taskId: step.taskId,
                        text: trimmed,
                        completed: step.completed,
                        completedAt: step.completedAt,
                        sortOrder: step.sortOrder,
                        createdAt: step.createdAt,
                        updatedAt: step.updatedAt
                    )
                }
            } catch {}
        }
    }
}
