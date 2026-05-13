import Foundation

enum DatePreset: String, CaseIterable, Identifiable {
    case today = "Today"
    case yesterday = "Yesterday"
    case thisWeek = "This Week"
    case lastWeek = "Last Week"
    case thisMonth = "This Month"

    var id: String { rawValue }

    func dateRange() -> (start: Date, end: Date) {
        let calendar = Calendar.current
        let now = Date()
        let todayStart = calendar.startOfDay(for: now)

        switch self {
        case .today:
            let end = calendar.date(byAdding: .day, value: 1, to: todayStart)!
            return (todayStart, end)
        case .yesterday:
            let start = calendar.date(byAdding: .day, value: -1, to: todayStart)!
            return (start, todayStart)
        case .thisWeek:
            let weekday = calendar.component(.weekday, from: now)
            let daysFromMonday = (weekday + 5) % 7
            let weekStart = calendar.date(byAdding: .day, value: -daysFromMonday, to: todayStart)!
            let weekEnd = calendar.date(byAdding: .day, value: 1, to: todayStart)!
            return (weekStart, weekEnd)
        case .lastWeek:
            let weekday = calendar.component(.weekday, from: now)
            let daysFromMonday = (weekday + 5) % 7
            let thisWeekStart = calendar.date(byAdding: .day, value: -daysFromMonday, to: todayStart)!
            let lastWeekStart = calendar.date(byAdding: .day, value: -7, to: thisWeekStart)!
            return (lastWeekStart, thisWeekStart)
        case .thisMonth:
            let monthStart = calendar.date(from: calendar.dateComponents([.year, .month], from: now))!
            let monthEnd = calendar.date(byAdding: .day, value: 1, to: todayStart)!
            return (monthStart, monthEnd)
        }
    }
}

@Observable
final class ReportsViewModel: @unchecked Sendable {
    var datePreset: DatePreset = .thisWeek
    var groupFilter: UUID?
    var summary: String?
    var completedTasks: [FocusTask] = []
    var isLoading = false
    var isSummaryLoading = false
    var errorMessage: String?

    private let taskRepo: TaskRepository
    private let reportService: ReportService

    init(
        taskRepo: TaskRepository = .shared,
        reportService: ReportService = .shared
    ) {
        self.taskRepo = taskRepo
        self.reportService = reportService
    }

    // MARK: - Loading

    func loadReport() async {
        isLoading = true
        errorMessage = nil
        summary = nil

        let range = datePreset.dateRange()

        do {
            // Fetch completed tasks (endedAt IS NOT NULL)
            let allCompleted = try await taskRepo.fetchTasks(
                groupId: groupFilter,
                activeOnly: false
            )

            // Filter by date range (ended_at within range)
            completedTasks = allCompleted.filter { task in
                guard let endedAt = task.endedAt else { return false }
                return endedAt >= range.start && endedAt < range.end
            }
        } catch {
            errorMessage = error.localizedDescription
        }

        isLoading = false

        // Generate summary in parallel (non-blocking)
        if !completedTasks.isEmpty {
            await loadSummary()
        }
    }

    func loadSummary() async {
        isSummaryLoading = true
        let range = datePreset.dateRange()

        do {
            summary = try await reportService.generateSummary(
                startDate: range.start,
                endDate: range.end,
                groupId: groupFilter
            )
        } catch {
            // Summary is non-critical, fail silently
            summary = nil
        }

        isSummaryLoading = false
    }
}
