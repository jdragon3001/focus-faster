import SwiftUI

struct ToastView: View {
    let message: String
    let icon: String?
    let style: ToastStyle

    enum ToastStyle {
        case info
        case success
        case error

        var color: Color {
            switch self {
            case .info: FocusColor.accentBlue
            case .success: FocusColor.accentGreen
            case .error: FocusColor.accentRose
            }
        }
    }

    init(_ message: String, icon: String? = nil, style: ToastStyle = .info) {
        self.message = message
        self.icon = icon
        self.style = style
    }

    var body: some View {
        HStack(spacing: FocusSpacing.sm) {
            if let icon {
                Image(systemName: icon)
                    .font(.system(size: 13))
                    .foregroundStyle(style.color)
            }

            Text(message)
                .font(FocusFont.body(14))
                .foregroundStyle(FocusColor.textPrimary)
        }
        .padding(.horizontal, FocusSpacing.lg)
        .padding(.vertical, FocusSpacing.md)
        .background(FocusColor.bgSecondary)
        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.md))
        .shadow(color: .black.opacity(0.3), radius: 8, y: 4)
    }
}

// MARK: - Toast Modifier

struct ToastModifier: ViewModifier {
    @Binding var isPresented: Bool
    let message: String
    let icon: String?
    let style: ToastView.ToastStyle
    let duration: TimeInterval

    func body(content: Content) -> some View {
        content
            .overlay(alignment: .top) {
                if isPresented {
                    ToastView(message, icon: icon, style: style)
                        .padding(.top, FocusSpacing.xl)
                        .transition(
                            .move(edge: .top)
                            .combined(with: .opacity)
                        )
                        .onAppear {
                            DispatchQueue.main.asyncAfter(deadline: .now() + duration) {
                                withAnimation(.easeInOut(duration: 0.3)) {
                                    isPresented = false
                                }
                            }
                        }
                        .zIndex(999)
                }
            }
            .animation(.spring(duration: 0.4), value: isPresented)
    }
}

extension View {
    func toast(
        isPresented: Binding<Bool>,
        message: String,
        icon: String? = nil,
        style: ToastView.ToastStyle = .info,
        duration: TimeInterval = 2.5
    ) -> some View {
        modifier(
            ToastModifier(
                isPresented: isPresented,
                message: message,
                icon: icon,
                style: style,
                duration: duration
            )
        )
    }
}
