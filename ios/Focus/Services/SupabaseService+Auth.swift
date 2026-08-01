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

    /// Permanently deletes the signed-in account and all of its data.
    /// The server derives the account from the caller's JWT, so this can only
    /// ever delete the current user. Required by App Store Guideline 5.1.1(v).
    func deleteAccount() async throws {
        let response: DeleteAccountResponse = try await client.functions.invoke("delete-account")
        guard response.success else {
            throw NSError(
                domain: "SupabaseService",
                code: -1,
                userInfo: [NSLocalizedDescriptionKey: response.error ?? "Could not delete account."]
            )
        }
        // Session is dead server-side; clear it locally so the app returns to auth.
        try? await client.auth.signOut()
    }
}

struct DeleteAccountResponse: Decodable {
    let success: Bool
    let error: String?
}
