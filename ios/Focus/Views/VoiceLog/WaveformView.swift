import SwiftUI

struct WaveformView: View {
    let audioLevel: Float

    private let barCount = 24
    private let maxBarHeight: CGFloat = 50
    private let minBarHeight: CGFloat = 4
    private let barWidth: CGFloat = 3
    private let barSpacing: CGFloat = 3

    @State private var randomOffsets: [CGFloat] = []

    var body: some View {
        HStack(alignment: .center, spacing: barSpacing) {
            ForEach(0..<barCount, id: \.self) { index in
                let offset = randomOffsets.indices.contains(index)
                    ? randomOffsets[index]
                    : 0.5

                let levelInfluence = CGFloat(audioLevel)
                let height = minBarHeight
                    + (maxBarHeight - minBarHeight) * levelInfluence * offset

                RoundedRectangle(cornerRadius: barWidth / 2)
                    .fill(FocusColor.accentBlue)
                    .frame(width: barWidth, height: height)
                    .animation(
                        .spring(response: 0.15, dampingFraction: 0.6),
                        value: audioLevel
                    )
            }
        }
        .frame(height: 60)
        .onAppear {
            randomOffsets = (0..<barCount).map { _ in
                CGFloat.random(in: 0.3...1.0)
            }
        }
        .onChange(of: audioLevel) { _, _ in
            // Shuffle offsets slightly each update for organic movement
            randomOffsets = randomOffsets.map { base in
                let jitter = CGFloat.random(in: -0.15...0.15)
                return max(0.2, min(1.0, base + jitter))
            }
        }
    }
}
