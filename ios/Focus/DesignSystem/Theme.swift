import SwiftUI
import UIKit

enum AppearanceMode: String, CaseIterable, Identifiable {
    case light
    case dark
    case system

    var id: String { rawValue }

    var label: String {
        switch self {
        case .light: "Light"
        case .dark: "Dark"
        case .system: "System"
        }
    }

    var uiStyle: UIUserInterfaceStyle {
        switch self {
        case .light: .light
        case .dark: .dark
        case .system: .unspecified
        }
    }
}

@MainActor @Observable
final class AppearanceManager {
    static let shared = AppearanceManager()

    var mode: AppearanceMode = .dark {
        didSet {
            UserDefaults.standard.set(mode.rawValue, forKey: "appearance_mode")
            applyToWindows()
        }
    }

    private init() {
        if let stored = UserDefaults.standard.string(forKey: "appearance_mode"),
           let restored = AppearanceMode(rawValue: stored)
        {
            mode = restored
        }
    }

    func applyToWindows() {
        let style = mode.uiStyle
        for scene in UIApplication.shared.connectedScenes {
            guard let windowScene = scene as? UIWindowScene else { continue }
            for window in windowScene.windows {
                window.overrideUserInterfaceStyle = style
            }
        }
    }
}
