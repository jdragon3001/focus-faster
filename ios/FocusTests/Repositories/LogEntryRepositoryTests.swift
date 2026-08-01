import Testing
@testable import Focus

// LogEntryRepository is a `final class` singleton hardcoded to
// `SupabaseService.shared` (itself a singleton with a private init reading
// Bundle.main). Neither exposes an injection point for a fake HTTP transport,
// so the actual query it builds (order by created_at desc, .limit(pageSize),
// then .reversed()) cannot be exercised without a real network round trip.
// `FakeLogEntryRepository` in Fakes.swift stands in for this repository at the
// view-model layer, but it doesn't reimplement the paging/ordering logic, so
// testing against the fake wouldn't verify the real repository's behavior.
//
// This is a production DI gap, not something fixable from the test target --
// see the report for the recommended fix (inject a URLSession/SupabaseClient
// into SupabaseService). The one thing that's directly testable without
// touching the network is the page-size constant that the paging behavior
// hinges on.
@Suite("LogEntryRepository")
struct LogEntryRepositoryTests {
    @Test func pageSizeIsTwoHundred() {
        #expect(LogEntryRepository.pageSize == 200)
    }
}
