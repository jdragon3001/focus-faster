import Foundation
import Supabase

extension SupabaseService {
    /// Convenience accessor to the Realtime manager singleton.
    var realtime: RealtimeManager {
        RealtimeManager.shared
    }
}
