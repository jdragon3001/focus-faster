import { useCallback, useRef, useEffect } from 'react';
import { useAudioRecorder } from './useAudioRecorder';
import { useVoiceCommandStore } from '../stores/voice-command';
import { useTasksStore } from '../stores/tasks';
import { useToastStore } from '../stores/toast';
import { api } from '../lib/api';

interface VoiceCommandResponse {
  commandId: string;
  transcript: string;
}

export function useVoiceCommand() {
  const { isRecording, duration, startRecording, stopRecording } = useAudioRecorder();
  const {
    phase, transcript, summary, error,
    setPhase, setAnalyzing, setError, reset,
  } = useVoiceCommandStore();
  const addToast = useToastStore((s) => s.addToast);
  const autoDismissRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (isRecording && phase !== 'recording') {
      setPhase('recording');
    }
  }, [isRecording, phase, setPhase]);

  useEffect(() => {
    if (phase === 'done' || phase === 'error') {
      autoDismissRef.current = setTimeout(() => reset(), 4000);
    }
    return () => {
      if (autoDismissRef.current) clearTimeout(autoDismissRef.current);
    };
  }, [phase, reset]);

  const toggle = useCallback(async () => {
    if (inFlightRef.current) return;

    if (phase === 'recording' && isRecording) {
      inFlightRef.current = true;
      try {
        const blob = await stopRecording();
        if (blob.size === 0) {
          addToast('No audio captured — try again', 'error');
          reset();
          return;
        }

        setPhase('transcribing');

        const formData = new FormData();
        formData.append('audio', blob, `recording.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`);

        const currentTaskId = useTasksStore.getState().currentTaskId;
        const activeGroupId = useTasksStore.getState().activeGroupId;
        if (currentTaskId) formData.append('current_task_id', currentTaskId);
        if (activeGroupId) formData.append('current_group_id', activeGroupId);

        try {
          const res = await api.upload<VoiceCommandResponse>('/voice/command', formData);
          if (res.success && res.data) {
            setAnalyzing(res.data.commandId, res.data.transcript);
          } else {
            setError(res.error ?? 'Voice command failed');
          }
        } catch {
          setError('Network error — please try again');
        }
      } finally {
        inFlightRef.current = false;
      }
    } else if (phase === 'idle') {
      try {
        await startRecording();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Microphone access denied');
      }
    } else if (phase === 'done' || phase === 'error') {
      reset();
    }
  }, [phase, isRecording, stopRecording, startRecording, addToast, reset, setPhase, setAnalyzing, setError]);

  return {
    phase,
    transcript,
    summary,
    error,
    duration,
    isRecording,
    toggle,
    reset,
  };
}
