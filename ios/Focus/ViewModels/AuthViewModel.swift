import Foundation
import Supabase

@Observable
@MainActor
final class AuthViewModel {
    var isAuthenticated = false
    var isLoading = true
    var errorMessage: String?
    var email = ""
    var password = ""

    private let auth = SupabaseService.shared

    func initialize() {
        isLoading = true
        let hasSession = auth.currentSession != nil
        isAuthenticated = hasSession
        isLoading = false

        Task.detached { [weak self] in
            guard let self else { return }
            for await (event, _) in self.auth.client.auth.authStateChanges {
                await MainActor.run { [weak self] in
                    guard let self else { return }
                    switch event {
                    case .signedIn:
                        self.isAuthenticated = true
                    case .signedOut:
                        self.isAuthenticated = false
                    case .initialSession:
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
        // Must match web (web/src/pages/Register.tsx minLength={8}) -- both hit the
        // same Supabase Auth backend, so a weaker client rule here just means iOS
        // users can create accounts web would have rejected.
        guard password.count >= 8 else {
            errorMessage = "Password must be at least 8 characters"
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
