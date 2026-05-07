import Foundation
import Supabase

@Observable
final class AuthViewModel: @unchecked Sendable {
    var isAuthenticated = false
    var isLoading = true
    var errorMessage: String?
    var email = ""
    var password = ""

    private let auth = SupabaseService.shared

    func initialize() async {
        isLoading = true
        // Determine definitive initial state before showing any UI
        let hasSession = auth.currentSession != nil
        await MainActor.run {
            self.isAuthenticated = hasSession
            self.isLoading = false
        }

        // Listen for future auth changes after initial state is set
        Task { [weak self] in
            guard let self else { return }
            for await (event, _) in self.auth.client.auth.authStateChanges {
                await MainActor.run {
                    switch event {
                    case .signedIn:
                        self.isAuthenticated = true
                    case .signedOut:
                        self.isAuthenticated = false
                    case .initialSession:
                        // Suppress: the initial session state is resolved synchronously
                        // in initialize() via currentSession. Handling it here again
                        // would double-emit and trigger the 'emitLocalSessionAsInitialSession'
                        // deprecation warning from the Supabase SDK.
                        break
                    default:
                        break
                    }
                }
            }
        }
    }

    func signIn() async {
        guard !email.isEmpty, !password.isEmpty else {
            errorMessage = "Email and password required"
            return
        }
        errorMessage = nil
        isLoading = true
        do {
            try await auth.signInWithEmail(email: email, password: password)
            password = ""
        } catch {
            errorMessage = error.localizedDescription
        }
        isLoading = false
    }

    func signUp() async {
        guard !email.isEmpty, !password.isEmpty else {
            errorMessage = "Email and password required"
            return
        }
        guard password.count >= 6 else {
            errorMessage = "Password must be at least 6 characters"
            return
        }
        errorMessage = nil
        isLoading = true
        do {
            try await auth.signUpWithEmail(email: email, password: password)
            password = ""
        } catch {
            errorMessage = error.localizedDescription
        }
        isLoading = false
    }

    func signOut() async {
        do {
            try await auth.signOut()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
