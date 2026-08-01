import { vi } from 'vitest';

/** A fake MediaStreamTrack with a spy-able stop(). */
export interface FakeTrack {
  stop: ReturnType<typeof vi.fn>;
}

/**
 * Builds a fake MediaStream. Returns the stream plus its tracks separately so
 * tests can assert on `tracks` without casting the opaque `MediaStream` type.
 */
export function createFakeStream(trackCount = 1): { stream: MediaStream; tracks: FakeTrack[] } {
  const tracks: FakeTrack[] = Array.from({ length: trackCount }, () => ({ stop: vi.fn() }));
  const stream = { getTracks: () => tracks } as unknown as MediaStream;
  return { stream, tracks };
}

/**
 * Minimal MediaRecorder fake — enough surface for useAudioRecorder. Every
 * instance is tracked on the static `instances` array so tests can assert
 * whether/how many recorders were created, without the hook exposing its
 * internal ref.
 */
export class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  static isTypeSupported = vi.fn().mockReturnValue(true);

  state: 'inactive' | 'recording' = 'inactive';
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(
    public stream: MediaStream,
    opts?: { mimeType?: string },
  ) {
    this.mimeType = opts?.mimeType ?? 'audio/webm';
    FakeMediaRecorder.instances.push(this);
  }

  start(): void {
    this.state = 'recording';
  }

  stop(): void {
    this.state = 'inactive';
    this.onstop?.();
  }
}

/**
 * Stubs `navigator.mediaDevices.getUserMedia` and the global `MediaRecorder`
 * with the fakes above. Call from `beforeEach`; call `vi.unstubAllGlobals()`
 * in `afterEach` to avoid leaking the stub into other test files.
 */
export function installMediaMocks(): { getUserMedia: ReturnType<typeof vi.fn> } {
  FakeMediaRecorder.instances = [];
  const getUserMedia = vi.fn();
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia },
    configurable: true,
  });
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  return { getUserMedia };
}
