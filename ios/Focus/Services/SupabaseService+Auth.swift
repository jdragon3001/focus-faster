import Foundation
import Supabase

extension SupabaseService {

    var currentSession: Session? {
        client.auth.currentSession
    }

    var currentUser: User? {
        client.auth.currentSession?.user
    }

    @discardableResult
    func signInWithEmail(email: String, password: String) async throws -> Session {
        try await client.auth.signIn(email: email, password: password)
    }

    @discardableResult
    func signUpWithEmail(email: String, password: String) async throws -> AuthResponse {
        try await client.auth.signUp(email: email, password: password)
    }

    func signOut() async throws {
        try await client.auth.signOut()
    }
}
