import SwiftUI

struct ContentView: View {
    @State private var authVM = AuthViewModel()
    @Environment(RealtimeManager.self) private var realtimeManager

    var body: some View {
        ZStack {
            FocusColor.bgApp.ignoresSafeArea()

            if authVM.isLoading {
                ProgressView()
                    .tint(FocusColor.accentBlue)
            } else if authVM.isAuthenticated {
                DashboardView()
                    .onAppear { realtimeManager.subscribe() }
            } else {
                LoginView(authVM: authVM)
            }
        }
        .preferredColorScheme(.dark)
        .task { await authVM.initialize() }
        .onChange(of: authVM.isAuthenticated) { _, isAuth in
            if !isAuth { realtimeManager.unsubscribe() }
        }
    }
}
