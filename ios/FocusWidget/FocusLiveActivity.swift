import ActivityKit
import SwiftUI
import WidgetKit

struct FocusLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FocusActivityAttributes.self) { context in
            lockScreenView(context: context)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label {
                        Text(context.attributes.taskTitle)
                            .lineLimit(1)
                            .font(.system(size: 14, weight: .semibold))
                    } icon: {
                        Image(systemName: "checkmark.circle.fill")
                            .foregroundStyle(groupAccentColor(context.attributes.groupColor))
                    }
                }

                DynamicIslandExpandedRegion(.trailing) {
                    Text(context.state.sessionStartedAt, style: .timer)
                        .font(.system(size: 15, weight: .medium, design: .monospaced))
                        .foregroundStyle(.secondary)
                        .frame(width: 56, alignment: .trailing)
                }

                DynamicIslandExpandedRegion(.bottom) {
                    if context.state.substepsTotal > 0 {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text("\(context.state.substepsCompleted) of \(context.state.substepsTotal) steps")
                                    .font(.system(size: 12, weight: .medium))
                                    .foregroundStyle(.secondary)
                                Spacer()
                                Text(progressPercentage(context.state))
                                    .font(.system(size: 11, weight: .medium, design: .monospaced))
                                    .foregroundStyle(.tertiary)
                            }
                            ProgressView(
                                value: Double(context.state.substepsCompleted),
                                total: Double(max(context.state.substepsTotal, 1))
                            )
                            .tint(groupAccentColor(context.attributes.groupColor))
                        }
                        .padding(.top, 2)
                    }
                }
            } compactLeading: {
                HStack(spacing: 4) {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 10))
                        .foregroundStyle(groupAccentColor(context.attributes.groupColor))
                    Text(context.attributes.taskTitle)
                        .lineLimit(1)
                        .font(.caption2)
                }
            } compactTrailing: {
                Text(context.state.sessionStartedAt, style: .timer)
                    .font(.caption2.monospacedDigit())
            } minimal: {
                Image(systemName: "checkmark.circle.fill")
                    .foregroundStyle(groupAccentColor(context.attributes.groupColor))
            }
        }
    }

    // MARK: - Lock Screen

    @ViewBuilder
    private func lockScreenView(context: ActivityViewContext<FocusActivityAttributes>) -> some View {
        let accent = groupAccentColor(context.attributes.groupColor)

        HStack(spacing: 0) {
            // Leading color accent strip
            RoundedRectangle(cornerRadius: 2)
                .fill(accent)
                .frame(width: 4)
                .padding(.vertical, 4)

            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(context.attributes.taskTitle)
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(.white)
                            .lineLimit(2)

                        Text("Focus Session")
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(.white.opacity(0.4))
                    }

                    Spacer()

                    Text(context.state.sessionStartedAt, style: .timer)
                        .font(.system(size: 20, weight: .medium, design: .monospaced))
                        .foregroundStyle(.white.opacity(0.7))
                        .contentTransition(.numericText())
                }

                if context.state.substepsTotal > 0 {
                    HStack(spacing: 8) {
                        Text("\(context.state.substepsCompleted)/\(context.state.substepsTotal)")
                            .font(.system(size: 12, weight: .medium, design: .monospaced))
                            .foregroundStyle(.white.opacity(0.5))

                        GeometryReader { geo in
                            ZStack(alignment: .leading) {
                                Capsule()
                                    .fill(.white.opacity(0.12))
                                Capsule()
                                    .fill(accent.opacity(0.8))
                                    .frame(
                                        width: geo.size.width
                                            * CGFloat(context.state.substepsCompleted)
                                            / CGFloat(max(context.state.substepsTotal, 1))
                                    )
                            }
                        }
                        .frame(height: 4)
                    }
                }
            }
            .padding(.leading, 12)
        }
        .padding(16)
        .activityBackgroundTint(Color(red: 15 / 255, green: 23 / 255, blue: 42 / 255))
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

    private func progressPercentage(_ state: FocusActivityAttributes.ContentState) -> String {
        guard state.substepsTotal > 0 else { return "0%" }
        let pct = Int(Double(state.substepsCompleted) / Double(state.substepsTotal) * 100)
        return "\(pct)%"
    }
}
