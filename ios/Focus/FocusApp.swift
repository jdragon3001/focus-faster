import SwiftUI

@main
struct FocusApp: App {
    @Environment(\.scenePhase) private var scenePhase

    private let navigationManager = FocusNavigationManager.shared
    private let realtimeManager = RealtimeManager.shared
    private let appearance = AppearanceManager.shared

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environment(navigationManager)
                .environment(realtimeManager)
                .environment(appearance)
                .onAppear { appearance.applyToWindows() }
                .onOpenURL { url in
                    navigationManager.handleDeepLink(url)
                }
        }
        .onChange(of: scenePhase) { oldPhase, newPhase in
            switch newPhase {
            case .active:
                if SupabaseService.shared.currentSession != nil {
                    realtimeManager.subscribe()
                }
                Task {
                    await SessionHeartbeat.shared.handleScenePhase(isActive: true)
                }
            case .background, .inactive:
                if oldPhase == .active, newPhase == .background {
                    realtimeManager.unsubscribe()
                    Task {
                        await SessionHeartbeat.shared.handleScenePhase(isActive: false)
                    }
                }
            @unknown default:
                break
            }
        }
    }
}
