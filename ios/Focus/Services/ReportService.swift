import Foundation
import Supabase

final class ReportService: @unchecked Sendable {
    static let shared = ReportService()

    private let supabase = SupabaseService.shared

    private init() {}

    func generateSummary(startDate: Date, endDate: Date, groupId: UUID?) async throws -> String? {
        var params: [String: AnyJSON] = [
            "start_date": .string(formatISO8601(startDate)),
            "end_date": .string(formatISO8601(endDate)),
        ]

        if let groupId {
            params["group_id"] = .string(groupId.uuidString)
        }

        let response: ReportSummaryResponse = try await supabase.client.functions
            .invoke(
                "report-summary",
                options: .init(body: params)
            )

        return response.summary
    }
}

// MARK: - ISO8601 Formatting

private func formatISO8601(_ date: Date) -> String {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter.string(from: date)
}
