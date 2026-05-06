import SwiftUI

struct LogTimelineView: View {
    let entriesBySession: [(session: FocusSession, entries: [LogEntry])]
    let taskId: UUID
    let activeSession: FocusSession?
    let onDeleteEntry: (UUID) async -> Void
    let onCreateEntry: (String) async -> Void
    let onUpdateEntry: (UUID, String) async -> Void
    let onStartSession: () async -> Void

    @State private var newEntryText: String = ""
    @State private var editingEntryId: UUID?
    @State private var editingText: String = ""
    @State private var isSending = false
    @FocusState private var isInputFocused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: FocusSpacing.sm) {
            // Header
            Text("Activity Log")
                .font(FocusFont.heading(16))
                .foregroundStyle(FocusColor.textPrimary)
                .padding(.bottom, FocusSpacing.xs)

            if entriesBySession.allSatisfy({ $0.entries.isEmpty && $0.session.summary == nil }) {
                emptyState
            } else {
                ForEach(Array(entriesBySession.enumerated()), id: \.element.session.id) { index, group in
                    sessionBlock(
                        session: group.session,
                        entries: group.entries,
                        sessionNumber: index + 1
                    )
                }
            }

            // Text input for new log entry
            textInputBar
        }
        .padding(FocusSpacing.lg)
        .background(FocusColor.bgPrimary)
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.md))
    }

    @ViewBuilder
    private func sessionBlock(
        session: FocusSession,
        entries: [LogEntry],
        sessionNumber: Int
    ) -> some View {
        VStack(alignment: .leading, spacing: FocusSpacing.sm) {
            sessionDivider(session: session, number: sessionNumber)

            if let summary = session.summary, !summary.isEmpty {
                SessionSummaryView(summary: summary)
            }

            ForEach(entries) { entry in
                logEntryRow(entry)
            }
        }
    }

    @ViewBuilder
    private func sessionDivider(session: FocusSession, number: Int) -> some View {
        HStack(spacing: FocusSpacing.sm) {
            Rectangle()
                .fill(FocusColor.border.opacity(0.5))
                .frame(height: 1)

            let dateLabel = session.startedAt.formatted(
                .dateTime.month(.abbreviated).day()
            )
            HStack(spacing: FocusSpacing.xs) {
                Text("Session \(number) \u{00B7} \(dateLabel)")
                    .font(FocusFont.caption(11))
                    .foregroundStyle(FocusColor.textMuted)

                if session.isOpen {
                    Circle()
                        .fill(FocusColor.accentGreen)
                        .frame(width: 5, height: 5)
                }
            }
            .layoutPriority(1)

            Rectangle()
                .fill(FocusColor.border.opacity(0.5))
                .frame(height: 1)
        }
        .padding(.vertical, FocusSpacing.xs)
    }

    @ViewBuilder
    private func logEntryRow(_ entry: LogEntry) -> some View {
        HStack(alignment: .top, spacing: FocusSpacing.md) {
            // Timeline dot
            VStack(spacing: 0) {
                Circle()
                    .fill(FocusColor.accentBlue.opacity(0.6))
                    .frame(width: 6, height: 6)
                    .padding(.top, 6)
            }

            VStack(alignment: .leading, spacing: FocusSpacing.xs) {
                // Timestamp
                Text(entry.createdAt.formatted(.dateTime.hour().minute()))
                    .font(FocusFont.caption(10))
                    .foregroundStyle(FocusColor.textMuted.opacity(0.6))

                // Entry text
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
                Task { await onDeleteEntry(entry.id) }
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
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.lg))
        .overlay(
            RoundedRectangle(cornerRadius: FocusRadius.lg)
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
            if activeSession == nil {
                await onStartSession()
            }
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
