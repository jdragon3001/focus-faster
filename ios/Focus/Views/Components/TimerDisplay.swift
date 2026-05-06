import SwiftUI

struct TimerDisplay: View {
    let sessionDuration: TimeInterval
    let totalDuration: TimeInterval
    let isActive: Bool

    @State private var now = Date()
    private let timer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    var body: some View {
        HStack(spacing: FocusSpacing.lg) {
            // Session timer
            VStack(alignment: .leading, spacing: FocusSpacing.xs) {
                Text("Session")
                    .font(FocusFont.caption(11))
                    .foregroundStyle(FocusColor.textMuted)

                Text(formatDuration(sessionDuration))
                    .font(FocusFont.mono(20))
                    .foregroundStyle(
                        isActive
                            ? FocusColor.accentBlue
                            : FocusColor.textMuted
                    )
            }

            Divider()
                .frame(height: 32)
                .overlay(FocusColor.border)

            // Total timer
            VStack(alignment: .leading, spacing: FocusSpacing.xs) {
                Text("Total")
                    .font(FocusFont.caption(11))
                    .foregroundStyle(FocusColor.textMuted)

                Text(formatDuration(totalDuration))
                    .font(FocusFont.mono(20))
                    .foregroundStyle(FocusColor.textMuted)
            }

            Spacer()
        }
        .onReceive(timer) { _ in
            if isActive {
                now = Date()
            }
        }
    }

    private func formatDuration(_ interval: TimeInterval) -> String {
        let totalSeconds = Int(max(0, interval))
        let hours = totalSeconds / 3600
        let minutes = (totalSeconds % 3600) / 60
        let seconds = totalSeconds % 60

        if hours > 0 {
            return String(format: "%d:%02d:%02d", hours, minutes, seconds)
        }
        return String(format: "%02d:%02d", minutes, seconds)
    }
}
