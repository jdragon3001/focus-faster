import SwiftUI

enum FocusColor {
    static let bgPrimary = Color(red: 15/255, green: 23/255, blue: 42/255)
    static let bgSecondary = Color(red: 30/255, green: 41/255, blue: 59/255)
    static let bgTertiary = Color(red: 51/255, green: 65/255, blue: 85/255)
    static let bgApp = Color(red: 10/255, green: 10/255, blue: 12/255)

    static let textPrimary = Color(red: 226/255, green: 232/255, blue: 240/255)
    static let textSecondary = Color(red: 148/255, green: 163/255, blue: 184/255)
    static let textMuted = Color(red: 100/255, green: 116/255, blue: 139/255)

    static let accentBlue = Color(red: 125/255, green: 211/255, blue: 252/255)
    static let accentPurple = Color(red: 196/255, green: 181/255, blue: 253/255)
    static let accentGreen = Color(red: 134/255, green: 239/255, blue: 172/255)
    static let accentAmber = Color(red: 252/255, green: 211/255, blue: 77/255)
    static let accentRose = Color(red: 253/255, green: 164/255, blue: 175/255)

    static let border = Color(red: 51/255, green: 65/255, blue: 85/255)

    static func groupColor(from hex: String?) -> Color {
        guard let hex = hex else { return accentBlue }
        let trimmed = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        guard trimmed.count == 6, let val = UInt64(trimmed, radix: 16) else { return accentBlue }
        return Color(
            red: Double((val >> 16) & 0xFF) / 255,
            green: Double((val >> 8) & 0xFF) / 255,
            blue: Double(val & 0xFF) / 255
        )
    }
}

enum FocusSpacing {
    static let xs: CGFloat = 4
    static let sm: CGFloat = 8
    static let md: CGFloat = 12
    static let lg: CGFloat = 16
    static let xl: CGFloat = 24
    static let xxl: CGFloat = 32
}

enum FocusRadius {
    static let sm: CGFloat = 6
    static let md: CGFloat = 10
    static let lg: CGFloat = 16
    static let xl: CGFloat = 20
}

enum FocusFont {
    static func title(_ size: CGFloat = 24) -> Font { .system(size: size, weight: .semibold) }
    static func heading(_ size: CGFloat = 18) -> Font { .system(size: size, weight: .medium) }
    static func body(_ size: CGFloat = 15) -> Font { .system(size: size, weight: .regular) }
    static func caption(_ size: CGFloat = 13) -> Font { .system(size: size, weight: .regular) }
    static func mono(_ size: CGFloat = 13) -> Font { .system(size: size, weight: .regular, design: .monospaced) }
}
