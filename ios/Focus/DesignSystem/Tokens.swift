import SwiftUI
import UIKit

private func adaptiveColor(
    lightRed: CGFloat, lightGreen: CGFloat, lightBlue: CGFloat,
    darkRed: CGFloat, darkGreen: CGFloat, darkBlue: CGFloat
) -> Color {
    Color(uiColor: UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: darkRed, green: darkGreen, blue: darkBlue, alpha: 1)
        } else {
            return UIColor(red: lightRed, green: lightGreen, blue: lightBlue, alpha: 1)
        }
    })
}

enum FocusColor {
    // MARK: - Backgrounds

    static let bgApp = adaptiveColor(
        lightRed: 250/255, lightGreen: 250/255, lightBlue: 252/255,
        darkRed: 10/255, darkGreen: 10/255, darkBlue: 12/255
    )

    static let bgPrimary = adaptiveColor(
        lightRed: 255/255, lightGreen: 255/255, lightBlue: 255/255,
        darkRed: 15/255, darkGreen: 23/255, darkBlue: 42/255
    )

    static let bgSecondary = adaptiveColor(
        lightRed: 241/255, lightGreen: 245/255, lightBlue: 249/255,
        darkRed: 30/255, darkGreen: 41/255, darkBlue: 59/255
    )

    static let bgTertiary = adaptiveColor(
        lightRed: 226/255, lightGreen: 232/255, lightBlue: 240/255,
        darkRed: 51/255, darkGreen: 65/255, darkBlue: 85/255
    )

    // MARK: - Text

    static let textPrimary = adaptiveColor(
        lightRed: 15/255, lightGreen: 23/255, lightBlue: 42/255,
        darkRed: 226/255, darkGreen: 232/255, darkBlue: 240/255
    )

    static let textSecondary = adaptiveColor(
        lightRed: 71/255, lightGreen: 85/255, lightBlue: 105/255,
        darkRed: 148/255, darkGreen: 163/255, darkBlue: 184/255
    )

    static let textMuted = adaptiveColor(
        lightRed: 148/255, lightGreen: 163/255, lightBlue: 184/255,
        darkRed: 100/255, darkGreen: 116/255, darkBlue: 139/255
    )

    // MARK: - Accents (same in both modes — pastel palette)

    static let accentBlue = Color(red: 125/255, green: 211/255, blue: 252/255)
    static let accentPurple = Color(red: 196/255, green: 181/255, blue: 253/255)
    static let accentGreen = Color(red: 134/255, green: 239/255, blue: 172/255)
    static let accentAmber = Color(red: 252/255, green: 211/255, blue: 77/255)
    static let accentRose = Color(red: 253/255, green: 164/255, blue: 175/255)

    // MARK: - Border

    static let border = adaptiveColor(
        lightRed: 226/255, lightGreen: 232/255, lightBlue: 240/255,
        darkRed: 51/255, darkGreen: 65/255, darkBlue: 85/255
    )

    // MARK: - Utility

    /// Dark text for use on pastel accent backgrounds (always slate-900)
    static let textOnAccent = Color(red: 15/255, green: 23/255, blue: 42/255)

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
    static let md: CGFloat = 8
    static let lg: CGFloat = 10
    static let xl: CGFloat = 12
}

enum FocusFont {
    static func title(_ size: CGFloat = 24) -> Font { .system(size: size, weight: .semibold) }
    static func heading(_ size: CGFloat = 18) -> Font { .system(size: size, weight: .medium) }
    static func body(_ size: CGFloat = 15) -> Font { .system(size: size, weight: .regular) }
    static func caption(_ size: CGFloat = 13) -> Font { .system(size: size, weight: .regular) }
    static func mono(_ size: CGFloat = 13) -> Font { .system(size: size, weight: .regular, design: .monospaced) }
}
