import { useCallback, useRef, useEffect } from 'react';
import { useAudioRecorder } from './useAudioRecorder';
import { useVoiceCommandStore } from '../stores/voice-command';
import { useTasksStore } from '../stores/tasks';
import { useToastStore } from '../stores/toast';
import { supabase } from '../lib/supabase';
import { arrayBufferToBase64 } from '../lib/audio-utils';

async function executeActions(actions: Record<string, unknown>[]): Promise<void> {
  const tasks = useTasksStore.getState();

  for (const data of actions) {
    const action = data.action as string;
    if (action === 'create_task' && typeof data.title === 'string') {
      await tasks.createTask(data.title, data.group_id as string | undefined);
    } else if (action === 'complete_task' && typeof data.task_id === 'string') {
      await tasks.updateTask(data.task_id, { status: 'completed', ended_at: new Date().toISOString() });
    } else if (action === 'switch_task' && typeof data.task_id === 'string') {
      tasks.setCurrentTask(data.task_id);
    } else if (action === 'create_group' && typeof data.name === 'string') {
      await tasks.createGroup(data.name, (data.color as string) ?? undefined);
    } else if (action === 'rename_group' && typeof data.group_id === 'string' && typeof data.name === 'string') {
      await tasks.updateGroup(data.group_id, { name: data.name });
    } else if (action === 'reorder_group' && typeof data.group_id === 'string' && typeof data.position === 'number') {
      await tasks.updateGroup(data.group_id, { sort_order: data.position });
    } else if (action === 'delete_group' && typeof data.group_id === 'string') {
      await tasks.deleteGroup(data.group_id);
    }
  }

  tasks.fetchTasks();
  tasks.fetchGroups();
}

export function useVoiceCommand() {
  const { isRecording, duration, startRecording, stopRecording } = useAudioRecorder();
  const {
    phase, transcript, summary, error,
    setPhase, setDone, setError, reset,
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

        const arrayBuffer = await blob.arrayBuffer();
        const base64 = arrayBufferToBase64(arrayBuffer);

        const currentTaskId = useTasksStore.getState().currentTaskId;
        const activeGroupId = useTasksStore.getState().activeGroupId;

        try {
          const { data, error: fnError } = await supabase.functions.invoke('voice-command', {
            body: {
              audio: base64,
              mimeType: blob.type,
              current_task_id: currentTaskId,
              current_group_id: activeGroupId,
            },
          });
          if (!fnError && data) {
            const actions = (data.actions ?? []) as Record<string, unknown>[];
            if (data.transcript) {
              useVoiceCommandStore.getState().setTranscribing(data.transcript as string);
            }
            if (actions.length > 0) await executeActions(actions);
            setDone(data.summary as string ?? 'Done');
          } else {
            setError(fnError?.message ?? 'Voice command failed');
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
  }, [phase, isRecording, stopRecording, startRecording, addToast, reset, setPhase, setDone, setError]);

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
