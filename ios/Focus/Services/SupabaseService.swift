import Foundation
import Supabase

final class SupabaseService: @unchecked Sendable {
    static let shared = SupabaseService()

    let client: SupabaseClient

    private init() {
        let host = Bundle.main.infoDictionary?["SUPABASE_HOST"] as? String ?? ""
        let url = URL(string: "https://\(host)")!
        let key = Bundle.main.infoDictionary?["SUPABASE_ANON_KEY"] as? String ?? ""

        client = SupabaseClient(
            supabaseURL: url,
            supabaseKey: key
        )
    }
}
