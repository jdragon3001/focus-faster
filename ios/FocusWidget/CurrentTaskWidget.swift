import WidgetKit
import SwiftUI

struct CurrentTaskProvider: TimelineProvider {
    func placeholder(in context: Context) -> CurrentTaskEntry {
        CurrentTaskEntry(date: .now, taskTitle: "Working on project", sessionStart: .now, substepsCompleted: 2, substepsTotal: 5, groupColor: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (CurrentTaskEntry) -> Void) {
        let state = SharedDefaults.shared.sharedTaskState
        let entry = CurrentTaskEntry(
            date: .now,
            taskTitle: state.taskTitle.isEmpty ? "No active task" : state.taskTitle,
            sessionStart: state.sessionStartedAt,
            substepsCompleted: state.substepsCompleted,
            substepsTotal: state.substepsTotal,
            groupColor: state.groupColor
        )
        completion(entry)
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<CurrentTaskEntry>) -> Void) {
        let state = SharedDefaults.shared.sharedTaskState
        let entry = CurrentTaskEntry(
            date: .now,
            taskTitle: state.taskTitle.isEmpty ? "No active task" : state.taskTitle,
            sessionStart: state.sessionStartedAt,
            substepsCompleted: state.substepsCompleted,
            substepsTotal: state.substepsTotal,
            groupColor: state.groupColor
        )
        let timeline = Timeline(entries: [entry], policy: .after(.now.addingTimeInterval(900)))
        completion(timeline)
    }
}

struct CurrentTaskEntry: TimelineEntry {
    let date: Date
    let taskTitle: String
    let sessionStart: Date?
    let substepsCompleted: Int
    let substepsTotal: Int
    let groupColor: String?
}

struct CurrentTaskWidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: CurrentTaskEntry

    private let bgColor = Color(red: 15 / 255, green: 23 / 255, blue: 42 / 255)

    private var accent: Color {
        groupAccentColor(entry.groupColor)
    }

    private var isNoTask: Bool {
        entry.taskTitle == "No active task"
    }

    var body: some View {
        switch family {
        case .systemSmall:
            smallView
        default:
            mediumView
        }
    }

    // MARK: - Small Widget

    @ViewBuilder
    private var smallView: some View {
        if isNoTask {
            smallEmptyState
        } else {
            HStack(spacing: 0) {
                // Leading color accent strip
                RoundedRectangle(cornerRadius: 2)
                    .fill(accent)
                    .frame(width: 4)

                VStack(alignment: .leading, spacing: 6) {
                    Text(entry.taskTitle)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(.white)
                        .lineLimit(2)

                    Spacer(minLength: 0)

                    if let start = entry.sessionStart {
                        Text(start, style: .timer)
                            .font(.system(size: 22, weight: .medium, design: .monospaced))
                            .foregroundStyle(.white.opacity(0.7))
                            .contentTransition(.numericText())
                    }
                }
                .padding(.leading, 10)
                .padding(.vertical, 12)
                .padding(.trailing, 8)
            }
            .containerBackground(for: .widget) { bgColor }
        }
    }

    @ViewBuilder
    private var smallEmptyState: some View {
        VStack(spacing: 6) {
            Image(systemName: "circle.dashed")
                .font(.system(size: 24, weight: .light))
                .foregroundStyle(.white.opacity(0.2))
            Text("No active task")
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(.white.opacity(0.35))
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .containerBackground(for: .widget) { bgColor }
    }

    // MARK: - Medium Widget

    @ViewBuilder
    private var mediumView: some View {
        if isNoTask {
            mediumEmptyState
        } else {
            HStack(spacing: 0) {
                // Leading color accent strip
                RoundedRectangle(cornerRadius: 2)
                    .fill(accent)
                    .frame(width: 4)

                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(entry.taskTitle)
                                .font(.system(size: 16, weight: .semibold))
                                .foregroundStyle(.white)
                                .lineLimit(2)

                            Text("Focus Session")
                                .font(.system(size: 11, weight: .medium))
                                .foregroundStyle(.white.opacity(0.3))
                        }

                        Spacer()

                        if let start = entry.sessionStart {
                            Text(start, style: .timer)
                                .font(.system(size: 20, weight: .medium, design: .monospaced))
                                .foregroundStyle(.white.opacity(0.65))
                                .contentTransition(.numericText())
                        }
                    }

                    Spacer(minLength: 0)

                    if entry.substepsTotal > 0 {
                        HStack(spacing: 6) {
                            Text("\(entry.substepsCompleted)/\(entry.substepsTotal)")
                                .font(.system(size: 11, weight: .medium, design: .monospaced))
                                .foregroundStyle(.white.opacity(0.45))

                            GeometryReader { geo in
                                ZStack(alignment: .leading) {
                                    Capsule()
                                        .fill(.white.opacity(0.1))
                                    Capsule()
                                        .fill(accent.opacity(0.6))
                                        .frame(
                                            width: geo.size.width
                                                * CGFloat(entry.substepsCompleted)
                                                / CGFloat(max(entry.substepsTotal, 1))
                                        )
                                }
                            }
                            .frame(height: 4)
                        }
                    }
                }
                .padding(.leading, 12)
                .padding(.vertical, 12)
                .padding(.trailing, 14)
            }
            .containerBackground(for: .widget) { bgColor }
        }
    }

    @ViewBuilder
    private var mediumEmptyState: some View {
        HStack(spacing: 12) {
            Image(systemName: "checkmark.circle.badge.questionmark")
                .font(.system(size: 32, weight: .light))
                .foregroundStyle(.white.opacity(0.2))

            VStack(alignment: .leading, spacing: 2) {
                Text("No active task")
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(.white.opacity(0.4))
                Text("Start a task in Focus to see it here")
                    .font(.system(size: 12))
                    .foregroundStyle(.white.opacity(0.25))
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .containerBackground(for: .widget) { bgColor }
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

struct CurrentTaskWidget: Widget {
    let kind = "CurrentTaskWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: CurrentTaskProvider()) { entry in
            CurrentTaskWidgetView(entry: entry)
        }
        .configurationDisplayName("Current Task")
        .description("Shows your current task and session timer.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}
