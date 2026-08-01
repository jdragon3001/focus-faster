import Testing
@testable import Focus

// VoiceLogViewModel hardcodes `AudioService.shared` and `TranscriptionService.shared`
// (both concrete singletons, no protocol seam) and calls them from `private`
// methods (`handleAutoStop`, `transcribe`'s inner call). `@testable import`
// does not lift `private`, and neither singleton is fakeable, so:
//   - `handleAutoStop(url:)` transcribing rather than discarding audio cannot
//     be verified without either a live network call to TranscriptionService
//     (not hermetic) or a production change to inject a protocol.
//   - `transcribe(taskId:)` likewise requires a real Edge Function round trip.
// These are reported as findings rather than worked around here.
//
// `reset()` is testable without touching either singleton: from any phase
// other than `.recording` it never calls AudioService, and even from
// `.recording` the call it fires (`AudioService.shared.cancelRecording()`) is
// a verified no-op when nothing is actually recording (its `stopRecording()`
// early-returns before touching AVAudioSession), so it's safe to exercise
// that branch here without a live microphone.
@Suite("VoiceLogViewModel")
@MainActor
struct VoiceLogViewModelTests {
    private func isIdle(_ phase: VoiceLogViewModel.Phase) -> Bool {
        if case .idle = phase { return true }
        return false
    }

    @Test func resetClearsAllStateFromADoneRecording() {
        let vm = VoiceLogViewModel()
        vm.phase = .done
        vm.recordingDuration = 42
        vm.audioLevel = 0.8
        vm.transcript = "hello"
        vm.errorMessage = "oops"

        vm.reset()

        #expect(isIdle(vm.phase))
        #expect(vm.recordingDuration == 0)
        #expect(vm.audioLevel == 0)
        #expect(vm.transcript == "")
        #expect(vm.errorMessage == nil)
    }

    /// Dismissing mid-recording must tear the view model back to idle rather
    /// than getting stuck showing a live timer over a torn-down recorder.
    @Test func resettingMidRecordingReturnsToIdleWithoutHanging() {
        let vm = VoiceLogViewModel()
        vm.phase = .recording
        vm.recordingDuration = 10

        vm.reset()

        #expect(isIdle(vm.phase))
        #expect(vm.recordingDuration == 0)
    }
}
