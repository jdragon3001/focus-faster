import SwiftUI

struct RecordButton: View {
    let isRecording: Bool
    let action: () -> Void

    @State private var pulseScale: CGFloat = 1.0

    private let buttonSize: CGFloat = 64

    var body: some View {
        Button(action: {
            let generator = UIImpactFeedbackGenerator(style: .medium)
            generator.impactOccurred()
            action()
        }) {
            ZStack {
                // Pulse ring behind button when recording
                if isRecording {
                    Circle()
                        .fill(FocusColor.accentBlue.opacity(0.2))
                        .frame(width: buttonSize + 20, height: buttonSize + 20)
                        .scaleEffect(pulseScale)
                }

                Circle()
                    .fill(FocusColor.accentBlue)
                    .frame(width: buttonSize, height: buttonSize)

                Image(systemName: isRecording ? "stop.fill" : "mic.fill")
                    .font(.system(size: 24, weight: .medium))
                    .foregroundStyle(FocusColor.textOnAccent)
            }
        }
        .onChange(of: isRecording) { _, recording in
            if recording {
                withAnimation(
                    .easeInOut(duration: 1.0)
                    .repeatForever(autoreverses: true)
                ) {
                    pulseScale = 1.3
                }
            } else {
                withAnimation(.easeOut(duration: 0.2)) {
                    pulseScale = 1.0
                }
            }
        }
        // Also drive the animation from onAppear so the pulse starts correctly when
        // the view is freshly inserted into the hierarchy (e.g., when VoiceLogSheet
        // switches from idleContent to recordingContent, SwiftUI creates a new
        // RecordButton instance and onChange never fires on first appear).
        .onAppear {
            if isRecording {
                withAnimation(
                    .easeInOut(duration: 1.0)
                    .repeatForever(autoreverses: true)
                ) {
                    pulseScale = 1.3
                }
            }
        }
    }
}
