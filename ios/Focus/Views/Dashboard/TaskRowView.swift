import SwiftUI

struct TaskRowView: View {
    let task: FocusTask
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

            Image(systemName: "chevron.right")
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(FocusColor.textMuted.opacity(0.4))
        }
        .padding(.vertical, FocusSpacing.md)
        .padding(.horizontal, FocusSpacing.md)
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private var statusIndicator: some View {
        if task.isActive {
            Circle()
                .stroke(FocusColor.textMuted.opacity(0.5), lineWidth: 1.5)
        } else {
            Image(systemName: "checkmark")
                .font(.system(size: 8, weight: .bold))
                .foregroundStyle(FocusColor.accentGreen.opacity(0.7))
        }
    }
}
