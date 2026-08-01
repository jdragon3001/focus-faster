import { useState } from 'react';
import { useAudioRecorder } from '../hooks/useAudioRecorder';
import { supabase } from '../lib/supabase';
import { arrayBufferToBase64 } from '../lib/audio-utils';
import { useToastStore } from '../stores/toast';

interface RecordButtonProps {
  taskId: string;
}

export function RecordButton({ taskId }: RecordButtonProps) {
  const { isRecording, duration, error, startRecording, stopRecording, cancelRecording } = useAudioRecorder();
  const [isTranscribing, setIsTranscribing] = useState(false);
  const addToast = useToastStore((s) => s.addToast);

  const formatDuration = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const handleStop = async () => {
    const blob = await stopRecording();
    if (blob.size === 0) {
      addToast('No audio captured — try again', 'error');
      return;
    }

    setIsTranscribing(true);
    const arrayBuffer = await blob.arrayBuffer();
    const base64 = arrayBufferToBase64(arrayBuffer);

    const { data, error: fnError } = await supabase.functions.invoke('transcribe', {
      body: { audio: base64, mimeType: blob.type, taskId },
    });
    setIsTranscribing(false);

    if (!fnError && data?.transcript) {
      addToast('Audio transcribed', 'success');
    } else {
      addToast(fnError?.message ?? 'Transcription failed', 'error');
    }
  };

  if (error) {
    return (
      <div className="text-accent-rose text-xs px-3 py-2">
        Mic error: {error}
      </div>
    );
  }

  if (isTranscribing) {
    return (
      <button disabled className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-400 text-sm font-medium">
        Transcribing...
      </button>
    );
  }

  if (isRecording) {
    return (
      <div className="flex items-center gap-2">
        <button
          onClick={handleStop}
          className="px-4 py-2 rounded-lg bg-accent-rose/20 text-accent-rose hover:bg-accent-rose/30 text-sm font-medium transition-colors flex items-center gap-2"
        >
          <span className="w-2 h-2 rounded-full bg-accent-rose animate-pulse" />
          {formatDuration(duration)} — Stop
        </button>
        <button
          onClick={cancelRecording}
          className="px-2 py-2 text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
        >
          Cancel
        </button>
      </div>
    );
  }

  return (
    <button
      onClick={() => { startRecording().catch(() => {}); }}
      className="px-4 py-2 rounded-lg bg-accent-blue/20 text-accent-blue hover:bg-accent-blue/30 text-sm font-medium transition-colors"
    >
      Record
    </button>
  );
}
