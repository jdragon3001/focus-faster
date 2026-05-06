import AppIntents
import SwiftUI
import WidgetKit

// MARK: - Widget Intent (widget-safe, uses URL to open app)

struct WidgetLogUpdateIntent: AppIntent {
    nonisolated(unsafe) static var title: LocalizedStringResource = "Log Voice Update"
    nonisolated(unsafe) static var description = IntentDescription("Open Focus to record a voice update")
    nonisolated(unsafe) static var openAppWhenRun: Bool = true

    func perform() async throws -> some IntentResult {
        return .result()
    }
}

// MARK: - Provider

struct QuickLogProvider: TimelineProvider {
    func placeholder(in context: Context) -> QuickLogEntry {
        QuickLogEntry(
            date: .now,
            taskTitle: "Working on project",
            sessionStart: .now,
            substepsCompleted: 2,
            substepsTotal: 5,
            groupColor: nil,
            hasActiveTask: true
        )
    }

    func getSnapshot(in context: Context, completion: @escaping (QuickLogEntry) -> Void) {
        let state = SharedDefaults.shared.sharedTaskState
        let entry = QuickLogEntry(
            date: .now,
            taskTitle: state.taskTitle,
            sessionStart: state.sessionStartedAt,
            substepsCompleted: state.substepsCompleted,
            substepsTotal: state.substepsTotal,
            groupColor: state.groupColor,
            hasActiveTask: !state.taskTitle.isEmpty
        )
        completion(entry)
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<QuickLogEntry>) -> Void) {
        let state = SharedDefaults.shared.sharedTaskState
        let entry = QuickLogEntry(
            date: .now,
            taskTitle: state.taskTitle,
            sessionStart: state.sessionStartedAt,
            substepsCompleted: state.substepsCompleted,
            substepsTotal: state.substepsTotal,
            groupColor: state.groupColor,
            hasActiveTask: !state.taskTitle.isEmpty
        )
        let timeline = Timeline(entries: [entry], policy: .after(.now.addingTimeInterval(900)))
        completion(timeline)
    }
}

// MARK: - Entry

struct QuickLogEntry: TimelineEntry {
    let date: Date
    let taskTitle: String
    let sessionStart: Date?
    let substepsCompleted: Int
    let substepsTotal: Int
    let groupColor: String?
    let hasActiveTask: Bool
}

// MARK: - View

struct QuickLogWidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: QuickLogEntry

    private var accent: Color {
        groupAccentColor(entry.groupColor)
    }

    var body: some View {
        if entry.hasActiveTask {
            activeTaskView
        } else {
            emptyStateView
        }
    }

    @ViewBuilder
    private var activeTaskView: some View {
        HStack(spacing: 0) {
            // Leading color accent strip
            RoundedRectangle(cornerRadius: 2)
                .fill(accent)
                .frame(width: 4)

            VStack(alignment: .leading, spacing: 0) {
                // Top content area
                VStack(alignment: .leading, spacing: 4) {
                    Text(entry.taskTitle)
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(.white)
                        .lineLimit(2)

                    if let start = entry.sessionStart {
                        Text(start, style: .timer)
                            .font(.system(size: 13, weight: .medium, design: .monospaced))
                            .foregroundStyle(.white.opacity(0.5))
                    }

                    if entry.substepsTotal > 0 {
                        HStack(spacing: 6) {
                            Text("\(entry.substepsCompleted)/\(entry.substepsTotal)")
                                .font(.system(size: 11, weight: .medium, design: .monospaced))
                                .foregroundStyle(.white.opacity(0.45))

                            GeometryReader { geo in
                                ZStack(alignment: .leading) {
                                    Capsule().fill(.white.opacity(0.12))
                                    Capsule()
                                        .fill(accent.opacity(0.7))
                                        .frame(
                                            width: geo.size.width
                                                * CGFloat(entry.substepsCompleted)
                                                / CGFloat(max(entry.substepsTotal, 1))
                                        )
                                }
                            }
                            .frame(height: 3)
                        }
                    }
                }

                Spacer(minLength: 6)

                // Log Update button
                Button(intent: WidgetLogUpdateIntent()) {
                    HStack(spacing: 5) {
                        Image(systemName: "mic.fill")
                            .font(.system(size: 11, weight: .semibold))
                        Text("Log Update")
                            .font(.system(size: 12, weight: .semibold))
                    }
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                    .background(accent.opacity(0.35))
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .overlay(
                        RoundedRectangle(cornerRadius: 8)
                            .strokeBorder(accent.opacity(0.2), lineWidth: 1)
                    )
                }
                .buttonStyle(.plain)
            }
            .padding(.leading, 12)
            .padding(.vertical, 12)
            .padding(.trailing, 12)
        }
        .containerBackground(for: .widget) {
            Color(red: 15 / 255, green: 23 / 255, blue: 42 / 255)
        }
    }

    @ViewBuilder
    private var emptyStateView: some View {
        VStack(spacing: 8) {
            Image(systemName: "checkmark.circle.badge.questionmark")
                .font(.system(size: 28, weight: .light))
                .foregroundStyle(.white.opacity(0.25))
            Text("No active task")
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(.white.opacity(0.4))
            Text("Start a task in Focus to log updates")
                .font(.system(size: 11))
                .foregroundStyle(.white.opacity(0.25))
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .containerBackground(for: .widget) {
            Color(red: 15 / 255, green: 23 / 255, blue: 42 / 255)
        }
    }

    // MARK: - Helpers

    private func groupAccentColor(_ hex: String?) -> Color {
        guard let hex else { return Color(red: 125 / 255, green: 211 / 255, blue: 252 / 255) }
        let trimmed = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        guard trimmed.count == 6, let val = UInt64(trimmed, radix: 16) else {
            return Color(red: 125 / 255, green: 211 / 255, blue: 252 / 255)
        }
        return Color(
            red: Double((val >> 16) & 0xFF) / 255,
            green: Double((val >> 8) & 0xFF) / 255,
            blue: Double(val & 0xFF) / 255
        )
    }
}

// MARK: - Widget Configuration

struct QuickLogWidget: Widget {
    let kind = "QuickLogWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: QuickLogProvider()) { entry in
            QuickLogWidgetView(entry: entry)
        }
        .configurationDisplayName("Quick Log")
        .description("Log a voice update for your current task.")
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}
