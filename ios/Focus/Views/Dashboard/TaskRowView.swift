import SwiftUI

struct TaskRowView: View {
    let task: FocusTask
    let isCurrent: Bool
    let groupColor: Color

    var body: some View {
        HStack(spacing: FocusSpacing.md) {
            // Group color accent
            RoundedRectangle(cornerRadius: 2)
                .fill(groupColor)
                .frame(width: 3, height: 36)

            // Status indicator
            statusIndicator
                .frame(width: 12, height: 12)

            // Task info
            VStack(alignment: .leading, spacing: 3) {
                Text(task.title)
                    .font(FocusFont.body(15))
                    .foregroundStyle(
                        task.isCompleted
                            ? FocusColor.textMuted
                            : FocusColor.textPrimary
                    )
                    .strikethrough(task.isCompleted, color: FocusColor.textMuted.opacity(0.5))
                    .lineLimit(2)

                if let endedAt = task.endedAt {
                    Text("Completed \(endedAt.formatted(.relative(presentation: .named)))")
                        .font(FocusFont.caption(11))
                        .foregroundStyle(FocusColor.textMuted.opacity(0.7))
                }
            }

            Spacer()

            // Current task indicator
            if isCurrent {
                Text("Current")
                    .font(FocusFont.caption(10))
                    .fontWeight(.medium)
                    .foregroundStyle(FocusColor.accentBlue)
                    .padding(.horizontal, FocusSpacing.sm)
                    .padding(.vertical, FocusSpacing.xs)
                    .background(FocusColor.accentBlue.opacity(0.1))
                    .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
            }

            Image(systemName: "chevron.right")
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(FocusColor.textMuted.opacity(0.4))
        }
        .padding(.vertical, FocusSpacing.md)
        .padding(.horizontal, FocusSpacing.md)
        .background(
            isCurrent
                ? FocusColor.bgPrimary.opacity(0.6)
                : Color.clear
        )
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private var statusIndicator: some View {
        if isCurrent {
            Circle()
                .fill(FocusColor.accentBlue)
        } else if task.isActive {
            Circle()
                .stroke(FocusColor.textMuted.opacity(0.5), lineWidth: 1.5)
        } else {
            Image(systemName: "checkmark")
                .font(.system(size: 8, weight: .bold))
                .foregroundStyle(FocusColor.accentGreen.opacity(0.7))
        }
    }
}
