import SwiftUI

struct FocusTheme {
    let background: Color
    let surface: Color
    let surfaceSecondary: Color
    let text: Color
    let textSecondary: Color
    let textMuted: Color
    let border: Color
    let accent: Color

    static let dark = FocusTheme(
        background: FocusColor.bgApp,
        surface: FocusColor.bgPrimary,
        surfaceSecondary: FocusColor.bgSecondary,
        text: FocusColor.textPrimary,
        textSecondary: FocusColor.textSecondary,
        textMuted: FocusColor.textMuted,
        border: FocusColor.border,
        accent: FocusColor.accentBlue
    )

    static let light = FocusTheme(
        background: Color(red: 250/255, green: 250/255, blue: 252/255),
        surface: .white,
        surfaceSecondary: Color(red: 241/255, green: 245/255, blue: 249/255),
        text: Color(red: 15/255, green: 23/255, blue: 42/255),
        textSecondary: Color(red: 71/255, green: 85/255, blue: 105/255),
        textMuted: Color(red: 148/255, green: 163/255, blue: 184/255),
        border: Color(red: 226/255, green: 232/255, blue: 240/255),
        accent: Color(red: 59/255, green: 130/255, blue: 246/255)
    )
}

private struct ThemeKey: EnvironmentKey {
    static let defaultValue = FocusTheme.dark
}

extension EnvironmentValues {
    var theme: FocusTheme {
        get { self[ThemeKey.self] }
        set { self[ThemeKey.self] = newValue }
    }
}
