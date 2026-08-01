import SwiftUI

struct LogTimelineView: View {
    let logEntries: [LogEntry]
    let onDeleteEntry: (UUID) async -> Void
    let onCreateEntry: (String) async -> Void
    let onUpdateEntry: (UUID, String) async -> Void

    @State private var newEntryText: String = ""
    @State private var editingEntryId: UUID?
    @State private var editingText: String = ""
    @State private var isSending = false
    @State private var pendingDeleteEntryId: UUID?
    @FocusState private var isInputFocused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: FocusSpacing.sm) {
            Text("Activity Log")
                .font(FocusFont.heading(16))
                .foregroundStyle(FocusColor.textPrimary)
                .padding(.bottom, FocusSpacing.xs)

            if logEntries.isEmpty {
                emptyState
            } else {
                ForEach(logEntries) { entry in
                    logEntryRow(entry)
                }
            }

            textInputBar
        }
        .padding(FocusSpacing.lg)
        .background(FocusColor.bgPrimary)
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.md))
        .alert(
            "Delete this log entry?",
            isPresented: Binding(
                get: { pendingDeleteEntryId != nil },
                set: { if !$0 { pendingDeleteEntryId = nil } }
            ),
            presenting: pendingDeleteEntryId
        ) { entryId in
            Button("Cancel", role: .cancel) { pendingDeleteEntryId = nil }
            Button("Delete", role: .destructive) {
                Task { await onDeleteEntry(entryId) }
                pendingDeleteEntryId = nil
            }
        } message: { _ in
            Text("Voice log entries cannot be recovered once deleted.")
        }
    }

    @ViewBuilder
    private func logEntryRow(_ entry: LogEntry) -> some View {
        HStack(alignment: .top, spacing: FocusSpacing.md) {
            VStack(spacing: 0) {
                Circle()
                    .fill(FocusColor.accentBlue.opacity(0.6))
                    .frame(width: 6, height: 6)
                    .padding(.top, 6)
            }

            VStack(alignment: .leading, spacing: FocusSpacing.xs) {
                Text(entry.createdAt.formatted(.dateTime.hour().minute()))
                    .font(FocusFont.caption(10))
                    .foregroundStyle(FocusColor.textMuted.opacity(0.6))

                if editingEntryId == entry.id {
                    editableEntryField(entry)
                } else {
                    Text(entry.cleanedText ?? entry.transcript)
                        .font(FocusFont.body(14))
                        .foregroundStyle(FocusColor.textPrimary.opacity(0.9))
                        .fixedSize(horizontal: false, vertical: true)
                        .onTapGesture {
                            editingEntryId = entry.id
                            editingText = entry.cleanedText ?? entry.transcript
                        }
                }
            }

            Spacer()
        }
        .padding(.vertical, FocusSpacing.xs)
        .contextMenu {
            Button {
                editingEntryId = entry.id
                editingText = entry.cleanedText ?? entry.transcript
            } label: {
                Label("Edit", systemImage: "pencil")
            }

            Button(role: .destructive) {
                pendingDeleteEntryId = entry.id
            } label: {
                Label("Delete", systemImage: "trash")
            }
        }
    }

    @ViewBuilder
    private func editableEntryField(_ entry: LogEntry) -> some View {
        VStack(alignment: .leading, spacing: FocusSpacing.xs) {
            TextField("Edit entry", text: $editingText, axis: .vertical)
                .font(FocusFont.body(14))
                .foregroundStyle(FocusColor.textPrimary)
                .textFieldStyle(.plain)
                .onSubmit {
                    submitEdit(entryId: entry.id)
                }

            HStack(spacing: FocusSpacing.md) {
                Button("Save") {
                    submitEdit(entryId: entry.id)
                }
                .font(FocusFont.caption(12))
                .fontWeight(.medium)
                .foregroundStyle(FocusColor.accentBlue)

                Button("Cancel") {
                    editingEntryId = nil
                    editingText = ""
                }
                .font(FocusFont.caption(12))
                .foregroundStyle(FocusColor.textMuted)
            }
        }
        .padding(FocusSpacing.sm)
        .background(FocusColor.bgSecondary)
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
    }

    // MARK: - Text Input Bar

    @ViewBuilder
    private var textInputBar: some View {
        HStack(spacing: FocusSpacing.sm) {
            TextField("Type a log entry...", text: $newEntryText, axis: .vertical)
                .font(FocusFont.body(14))
                .foregroundStyle(FocusColor.textPrimary)
                .textFieldStyle(.plain)
                .lineLimit(1...4)
                .focused($isInputFocused)
                .onSubmit {
                    sendTextEntry()
                }

            Button {
                sendTextEntry()
            } label: {
                if isSending {
                    ProgressView()
                        .tint(FocusColor.accentBlue)
                        .scaleEffect(0.8)
                        .frame(width: 28, height: 28)
                } else {
                    Image(systemName: "arrow.up.circle.fill")
                        .font(.system(size: 24))
                        .foregroundStyle(
                            newEntryText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                                ? FocusColor.textMuted.opacity(0.4)
                                : FocusColor.accentBlue
                        )
                }
            }
            .disabled(
                newEntryText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || isSending
            )
        }
        .padding(.horizontal, FocusSpacing.md)
        .padding(.vertical, FocusSpacing.sm + 2)
        .background(FocusColor.bgSecondary)
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.md))
        .overlay(
            RoundedRectangle(cornerRadius: FocusRadius.md)
                .stroke(FocusColor.border.opacity(0.5), lineWidth: 1)
        )
        .padding(.top, FocusSpacing.sm)
    }

    // MARK: - Actions

    private func sendTextEntry() {
        let text = newEntryText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !isSending else { return }

        isSending = true
        let capturedText = text
        newEntryText = ""
        isInputFocused = false

        Task {
            await onCreateEntry(capturedText)
            isSending = false
        }
    }

    private func submitEdit(entryId: UUID) {
        let text = editingText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }

        let capturedId = entryId
        let capturedText = text
        editingEntryId = nil
        editingText = ""

        Task {
            await onUpdateEntry(capturedId, capturedText)
        }
    }

    @ViewBuilder
    private var emptyState: some View {
        HStack {
            Spacer()
            VStack(spacing: FocusSpacing.sm) {
                Image(systemName: "text.bubble")
                    .font(.system(size: 24, weight: .ultraLight))
                    .foregroundStyle(FocusColor.textMuted.opacity(0.4))

                Text("No log entries yet")
                    .font(FocusFont.body(14))
                    .foregroundStyle(FocusColor.textMuted.opacity(0.6))
            }
            .padding(.vertical, FocusSpacing.xl)
            Spacer()
        }
    }
}
