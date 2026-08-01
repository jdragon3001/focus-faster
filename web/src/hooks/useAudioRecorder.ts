import { useState, useRef, useCallback, useEffect } from 'react';

interface AudioRecorderState {
  isRecording: boolean;
  duration: number;
  error: string | null;
}

export function useAudioRecorder() {
  const [state, setState] = useState<AudioRecorderState>({
    isRecording: false,
    duration: 0,
    error: null,
  });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const resolveRef = useRef<((blob: Blob) => void) | null>(null);
  // getUserMedia can't be aborted, so cancel/unmount during the permission
  // prompt is recorded here and checked once the promise finally resolves.
  const cancelledRef = useRef(false);
  const startingRef = useRef(false);
  // Bumped on every start and on every cancel. A getUserMedia promise that
  // settles after its attempt was abandoned compares stale and is ignored.
  const attemptRef = useRef(0);

  const cleanup = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    mediaRecorderRef.current = null;
    chunksRef.current = [];
  }, []);

  useEffect(
    () => () => {
      cancelledRef.current = true;
      cleanup();
    },
    [cleanup],
  );

  const startRecording = useCallback(async () => {
    if (startingRef.current || mediaRecorderRef.current) return;
    startingRef.current = true;
    cancelledRef.current = false;
    const attempt = ++attemptRef.current;
    try {
      setState({ isRecording: true, duration: 0, error: null });
      chunksRef.current = [];

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      // Cancelled while the permission prompt was open: drop the stream instead
      // of starting a recorder the UI no longer knows about.
      if (cancelledRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;

      // Safari prefers mp4, others prefer webm
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/mp4';

      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType });
        resolveRef.current?.(blob);
        resolveRef.current = null;
        cleanup();
        setState((s) => ({ ...s, isRecording: false }));
      };

      // A device disconnected mid-recording would otherwise leave isRecording
      // stuck true with no feedback.
      recorder.onerror = () => {
        resolveRef.current = null;
        cleanup();
        setState({ isRecording: false, duration: 0, error: 'Recording failed' });
      };

      recorder.start(250); // Collect chunks every 250ms

      timerRef.current = setInterval(() => {
        setState((s) => ({ ...s, duration: s.duration + 1 }));
      }, 1000);
    } catch (err) {
      // A rejection arriving after the user cancelled belongs to an abandoned
      // attempt. Bail before cleanup() and setState: a newer attempt may already
      // own mediaRecorderRef/streamRef, and tearing those down here would kill a
      // recording that is currently running. Reporting the error would also pop
      // an unsolicited "microphone access denied" over whatever they do next.
      if (attempt !== attemptRef.current) return;
      cleanup();
      setState({ isRecording: false, duration: 0, error: err instanceof Error ? err.message : 'Microphone access denied' });
      // Rethrow: isRecording was set optimistically before this await, so callers
      // have already moved their own UI into a recording state. Swallowing here
      // left that state with nothing to clear it — a denied mic prompt showed
      // "Listening" forever, with the stop button an inert no-op and no
      // explanation of what went wrong.
      throw err;
    } finally {
      // Only the current attempt may release the guard — otherwise a late
      // failure from an abandoned attempt would unlock a start that is still
      // in flight, letting a second recorder open concurrently.
      if (attempt === attemptRef.current) startingRef.current = false;
    }
  }, [cleanup]);

  const stopRecording = useCallback((): Promise<Blob> => {
    return new Promise((resolve) => {
      const recorder = mediaRecorderRef.current;
      if (!recorder || recorder.state === 'inactive') {
        // Stop pressed before getUserMedia resolved. isRecording was set
        // optimistically at start, so returning an empty blob without clearing it
        // left the caller resetting to idle while the pending start went on to
        // open the mic anyway — the UI then bounced straight back to "recording"
        // with a live stream the user could only escape via Cancel.
        cancelledRef.current = true;
        attemptRef.current++;
        startingRef.current = false;
        cleanup();
        setState({ isRecording: false, duration: 0, error: null });
        resolve(new Blob());
        return;
      }
      resolveRef.current = resolve;
      recorder.stop();
    });
  }, [cleanup]);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    // Also releases the start guard: getUserMedia cannot be aborted, so without
    // this a cancel during an unanswered permission prompt left startingRef
    // stuck true and every later click on the mic silently did nothing.
    attemptRef.current++;
    startingRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.onstop = null;
      mediaRecorderRef.current.stop();
    }
    resolveRef.current = null;
    cleanup();
    setState({ isRecording: false, duration: 0, error: null });
  }, [cleanup]);

  return { ...state, startRecording, stopRecording, cancelRecording };
}
