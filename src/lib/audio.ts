let mediaRecorder: MediaRecorder | null = null;
let audioContext: AudioContext | null = null;
let analyserNode: AnalyserNode | null = null;
let mediaStream: MediaStream | null = null;
let audioChunks: Blob[] = [];
let recording = false;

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
}

export async function stopRecording(): Promise<ArrayBuffer> {
  if (!recording || !mediaRecorder) {
    throw new Error('Not recording');
  }

  return new Promise<ArrayBuffer>((resolve, reject) => {
    if (!mediaRecorder) {
      reject(new Error('Not recording'));
      return;
    }

    mediaRecorder.onstop = async () => {
      try {
        const blob = new Blob(audioChunks, { type: mediaRecorder?.mimeType ?? 'audio/webm' });
        const arrayBuffer = await blob.arrayBuffer();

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

        resolve(arrayBuffer);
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
