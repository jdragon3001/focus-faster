let mediaRecorder: MediaRecorder | null = null;
let audioContext: AudioContext | null = null;
let analyserNode: AnalyserNode | null = null;
let mediaStream: MediaStream | null = null;
let audioChunks: Blob[] = [];
let recording = false;
let peakLevel = 0;
let recordingStartTime = 0;

export async function startRecording(): Promise<void> {
  if (recording) {
    throw new Error('Already recording');
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
      },
    });
  } catch {
    throw new Error('Microphone access denied');
  }

  mediaStream = stream;
  audioChunks = [];

  audioContext = new AudioContext();
  analyserNode = audioContext.createAnalyser();
  analyserNode.fftSize = 256;

  const source = audioContext.createMediaStreamSource(stream);
  source.connect(analyserNode);

  const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
    ? 'audio/webm;codecs=opus'
    : 'audio/webm';

  mediaRecorder = new MediaRecorder(stream, { mimeType });

  mediaRecorder.ondataavailable = (event: BlobEvent) => {
    if (event.data.size > 0) {
      audioChunks.push(event.data);
    }
  };

  mediaRecorder.start(100);
  recording = true;
  peakLevel = 0;
  recordingStartTime = Date.now();

  // Sample audio level periodically to track peak volume
  const levelInterval = setInterval(() => {
    if (!recording) {
      clearInterval(levelInterval);
      return;
    }
    const level = getAudioLevel();
    if (level > peakLevel) peakLevel = level;
  }, 100);
}

export interface RecordingResult {
  buffer: ArrayBuffer;
  durationMs: number;
  peakLevel: number;
}

// Minimum thresholds for a valid recording
const MIN_DURATION_MS = 500;
const MIN_PEAK_LEVEL = 0.01; // RMS level — very low threshold, just above dead silence

export function validateRecording(result: RecordingResult): string | null {
  if (result.durationMs < MIN_DURATION_MS) {
    return 'Recording was too short. Hold the button a bit longer.';
  }
  if (result.peakLevel < MIN_PEAK_LEVEL) {
    return 'No audio detected. Check your microphone and try again.';
  }
  return null;
}

export function cancelRecording(): void {
  if (!recording) return;
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.onstop = null;
    mediaRecorder.stop();
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => track.stop());
  }
  if (audioContext) {
    audioContext.close().catch(() => {});
  }
  mediaRecorder = null;
  audioContext = null;
  analyserNode = null;
  mediaStream = null;
  audioChunks = [];
  recording = false;
  peakLevel = 0;
  recordingStartTime = 0;
}

export async function stopRecording(): Promise<RecordingResult> {
  if (!recording || !mediaRecorder) {
    throw new Error('Not recording');
  }

  const capturedPeak = peakLevel;
  const capturedStartTime = recordingStartTime;

  return new Promise<RecordingResult>((resolve, reject) => {
    if (!mediaRecorder) {
      reject(new Error('Not recording'));
      return;
    }

    mediaRecorder.onstop = async () => {
      try {
        const blob = new Blob(audioChunks, { type: mediaRecorder?.mimeType ?? 'audio/webm' });
        const arrayBuffer = await blob.arrayBuffer();
        const durationMs = Date.now() - capturedStartTime;

        // Clean up
        if (mediaStream) {
          mediaStream.getTracks().forEach((track) => track.stop());
        }
        if (audioContext) {
          await audioContext.close();
        }

        mediaRecorder = null;
        audioContext = null;
        analyserNode = null;
        mediaStream = null;
        audioChunks = [];
        recording = false;
        peakLevel = 0;
        recordingStartTime = 0;

        resolve({ buffer: arrayBuffer, durationMs, peakLevel: capturedPeak });
      } catch (err) {
        reject(err);
      }
    };

    mediaRecorder.stop();
  });
}

export function getAudioLevel(): number {
  if (!recording || !analyserNode) {
    return 0;
  }

  const dataArray = new Uint8Array(analyserNode.fftSize);
  analyserNode.getByteTimeDomainData(dataArray);

  let sumSquares = 0;
  for (let i = 0; i < dataArray.length; i++) {
    const normalized = dataArray[i] / 128 - 1;
    sumSquares += normalized * normalized;
  }

  const rms = Math.sqrt(sumSquares / dataArray.length);
  return Math.min(1, Math.max(0, rms));
}

export function isRecording(): boolean {
  return recording;
}
