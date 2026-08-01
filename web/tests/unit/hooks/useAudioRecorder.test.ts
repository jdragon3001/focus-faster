import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useAudioRecorder } from '../../../src/hooks/useAudioRecorder';
import { installMediaMocks, createFakeStream, FakeMediaRecorder } from '../../mocks/media';

let getUserMedia: ReturnType<typeof installMediaMocks>['getUserMedia'];

beforeEach(() => {
  ({ getUserMedia } = installMediaMocks());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('cancelling during a pending permission prompt', () => {
  it('stops the stream and never starts a recorder once getUserMedia resolves', async () => {
    let resolveGetUserMedia!: (stream: MediaStream) => void;
    getUserMedia.mockReturnValue(new Promise<MediaStream>((r) => { resolveGetUserMedia = r; }));
    const { stream, tracks } = createFakeStream(2);

    const { result } = renderHook(() => useAudioRecorder());

    act(() => {
      void result.current.startRecording();
    });
    act(() => {
      result.current.cancelRecording();
    });

    resolveGetUserMedia(stream);

    await waitFor(() => {
      tracks.forEach((t) => expect(t.stop).toHaveBeenCalledTimes(1));
    });
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(result.current.isRecording).toBe(false);
  });
});

describe('startRecording re-entrancy', () => {
  it('ignores a second call while the first is still in flight, and orphans no stream', async () => {
    let resolveGetUserMedia!: (stream: MediaStream) => void;
    getUserMedia.mockReturnValue(new Promise<MediaStream>((r) => { resolveGetUserMedia = r; }));
    const { stream, tracks } = createFakeStream();

    const { result } = renderHook(() => useAudioRecorder());

    act(() => {
      void result.current.startRecording();
      void result.current.startRecording();
    });

    expect(getUserMedia).toHaveBeenCalledTimes(1);

    resolveGetUserMedia(stream);
    await waitFor(() => expect(FakeMediaRecorder.instances).toHaveLength(1));

    // Only one recorder was created, and its stream is the one that resolved —
    // no second stream was requested and left dangling.
    expect(FakeMediaRecorder.instances[0].stream).toBe(stream);
    expect(tracks.every((t) => t.stop.mock.calls.length === 0)).toBe(true);
  });
});

describe('unmounting mid-recording', () => {
  it('stops all tracks', async () => {
    const { stream, tracks } = createFakeStream(2);
    getUserMedia.mockResolvedValue(stream);

    const { result, unmount } = renderHook(() => useAudioRecorder());

    await act(async () => {
      await result.current.startRecording();
    });
    expect(result.current.isRecording).toBe(true);

    unmount();

    tracks.forEach((t) => expect(t.stop).toHaveBeenCalledTimes(1));
  });
});

describe('MediaRecorder error event', () => {
  it('resets isRecording and surfaces an error', async () => {
    const { stream } = createFakeStream();
    getUserMedia.mockResolvedValue(stream);

    const { result } = renderHook(() => useAudioRecorder());

    await act(async () => {
      await result.current.startRecording();
    });
    expect(result.current.isRecording).toBe(true);

    const recorder = FakeMediaRecorder.instances[0];
    act(() => {
      recorder.onerror?.();
    });

    expect(result.current.isRecording).toBe(false);
    expect(result.current.error).toBe('Recording failed');
  });
});

describe('microphone permission denial', () => {
  it('sets an error state AND rejects so callers can clear their own UI', async () => {
    // This used to deliberately resolve rather than reject. That left every
    // caller stranded: startRecording flips isRecording true optimistically
    // before awaiting getUserMedia, so the UI is already showing "Listening"
    // by the time permission is denied, and with nothing thrown there was no
    // signal to undo it — the pill sat on "Listening" forever, its stop button
    // an inert no-op, with no explanation shown to the user.
    getUserMedia.mockRejectedValue(new Error('Permission denied'));

    const { result } = renderHook(() => useAudioRecorder());

    let caught: Error | null = null;
    await act(async () => {
      try {
        await result.current.startRecording();
      } catch (err) {
        caught = err as Error;
      }
    });

    expect(caught).not.toBeNull();
    expect(caught!.message).toBe('Permission denied');
    expect(result.current.isRecording).toBe(false);
    expect(result.current.error).toBe('Permission denied');
    expect(FakeMediaRecorder.instances).toHaveLength(0);
  });
});

describe('stopping during a pending permission prompt', () => {
  it('clears isRecording and drops the stream instead of leaving the mic live', async () => {
    // isRecording is set optimistically before getUserMedia resolves, so the UI
    // offers a stop button while no recorder exists yet. Returning an empty blob
    // without clearing isRecording let the pending start open the mic anyway and
    // bounced the UI straight back into a recording state the user was stuck in.
    let resolveGetUserMedia!: (stream: MediaStream) => void;
    getUserMedia.mockReturnValue(new Promise<MediaStream>((r) => { resolveGetUserMedia = r; }));
    const { stream, tracks } = createFakeStream(1);

    const { result } = renderHook(() => useAudioRecorder());

    act(() => {
      void result.current.startRecording();
    });
    expect(result.current.isRecording).toBe(true);

    let blob!: Blob;
    await act(async () => {
      blob = await result.current.stopRecording();
    });

    expect(blob.size).toBe(0);
    expect(result.current.isRecording).toBe(false);

    resolveGetUserMedia(stream);

    await waitFor(() => {
      tracks.forEach((t) => expect(t.stop).toHaveBeenCalledTimes(1));
    });
    // The late-arriving stream must not be turned into a live recorder.
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(result.current.isRecording).toBe(false);
  });
});
