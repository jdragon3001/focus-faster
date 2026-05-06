import SwiftUI

struct SessionSummaryView: View {
    let summary: String

    var body: some View {
        VStack(alignment: .leading, spacing: FocusSpacing.sm) {
            HStack(spacing: FocusSpacing.sm) {
                Image(systemName: "doc.text")
                    .font(.system(size: 12))
                    .foregroundStyle(FocusColor.accentPurple)

                Text("Session Summary")
                    .font(FocusFont.caption(12))
                    .foregroundStyle(FocusColor.accentPurple)
            }

            Text(summary)
                .font(FocusFont.body(14))
                .foregroundStyle(FocusColor.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(FocusSpacing.md)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(FocusColor.accentPurple.opacity(0.06))
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
    }
}
