import SwiftUI

struct EmptyStateView: View {
    let icon: String
    let title: String
    let subtitle: String

    var body: some View {
        VStack(spacing: FocusSpacing.md) {
            Image(systemName: icon)
                .font(.system(size: 36, weight: .light))
                .foregroundStyle(FocusColor.textMuted)

            Text(title)
                .font(FocusFont.heading())
                .foregroundStyle(FocusColor.textSecondary)

            Text(subtitle)
                .font(FocusFont.body(14))
                .foregroundStyle(FocusColor.textMuted)
                .multilineTextAlignment(.center)
                .lineSpacing(2)
        }
        .padding(.horizontal, FocusSpacing.xxl)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }
}
