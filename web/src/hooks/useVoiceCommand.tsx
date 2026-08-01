import { useCallback, useRef, useEffect, createContext, useContext, type ReactNode } from 'react';
import { useAudioRecorder } from './useAudioRecorder';
import { useVoiceCommandStore } from '../stores/voice-command';
import { useTasksStore } from '../stores/tasks';
import { useTaskDetailStore } from '../stores/task-detail';
import { useToastStore } from '../stores/toast';
import { supabase } from '../lib/supabase';
import { arrayBufferToBase64 } from '../lib/audio-utils';

function resolveGroupId(name: string, groups: Array<{ id: string; name: string }>): string | null {
  const normalized = name.toLowerCase().trim();
  for (const g of groups) {
    if (g.name.toLowerCase().trim() === normalized) return g.id;
  }
  for (const g of groups) {
    if (g.name.toLowerCase().includes(normalized) || normalized.includes(g.name.toLowerCase())) return g.id;
  }
  return null;
}

async function executeActions(actions: Record<string, unknown>[]): Promise<void> {
  const store = useTasksStore.getState();
  const detailStore = useTaskDetailStore.getState();
  const groups = store.groups;

  for (const data of actions) {
    const action = data.action as string;
    const groupId = typeof data.group_name === 'string' ? resolveGroupId(data.group_name, groups) : null;

    if (action === 'log_update' && typeof data.task_id === 'string' && typeof data.text === 'string') {
      await detailStore.addLogEntry(data.task_id, data.text);
      // If the detail panel is open for a different task, also refetch so the
      // timeline reflects the new entry immediately.
      const openTaskId = detailStore.currentDetailTaskId;
      if (openTaskId && openTaskId !== data.task_id) {
        await detailStore.fetchTaskDetail(openTaskId);
      }
    } else if (action === 'create_task' && typeof data.title === 'string') {
      await store.createTask(data.title, groupId ?? undefined);
    } else if (action === 'complete_task' && typeof data.task_id === 'string') {
      await store.updateTask(data.task_id, { ended_at: new Date().toISOString() });
    } else if (action === 'move_task' && typeof data.task_id === 'string' && groupId) {
      await store.updateTask(data.task_id, { group_id: groupId });
    } else if (action === 'rename_task' && typeof data.task_id === 'string' && typeof data.title === 'string') {
      await store.updateTask(data.task_id, { title: data.title });
    } else if (action === 'create_group' && typeof data.name === 'string') {
      await store.createGroup(data.name, (data.color as string) ?? undefined);
    } else if (action === 'rename_group' && typeof data.group_name === 'string' && typeof data.new_name === 'string') {
      const gId = resolveGroupId(data.group_name, groups);
      if (gId) await store.updateGroup(gId, { name: data.new_name });
    } else if (action === 'reorder_group' && typeof data.group_name === 'string' && typeof data.position === 'number') {
      const gId = resolveGroupId(data.group_name, groups);
      if (gId) await store.updateGroup(gId, { sort_order: data.position });
    } else if (action === 'delete_group' && typeof data.group_name === 'string') {
      const gId = resolveGroupId(data.group_name, groups);
      if (gId) await store.deleteGroup(gId);
    }
  }

  store.fetchTasks();
  store.fetchGroups();
}

// One recorder for the whole app.
//
// This used to be a plain hook, so every component that called it got its OWN
// useAudioRecorder while the phase lived in a global zustand store. Whichever
// component started the recording owned the only live MediaRecorder, so `cancel`
// called from anywhere else reset the store but left the microphone running —
// and the isRecording effect below then bounced the phase straight back to
// 'recording'. Sharing one instance through context is what makes the global
// status pill able to cancel a recording it did not start.
function useVoiceCommandState() {
  const { isRecording, duration, startRecording, stopRecording, cancelRecording } = useAudioRecorder();
  const {
    phase, transcript, summary, error, activeSource,
    setPhase, setActiveSource, setDone, setWarning, setError, reset,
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
    if (phase === 'done' || phase === 'warning' || phase === 'error') {
      autoDismissRef.current = setTimeout(() => reset(), 4000);
    }
    return () => {
      if (autoDismissRef.current) clearTimeout(autoDismissRef.current);
    };
  }, [phase, reset]);

  const intentRef = useRef<string | undefined>(undefined);

  const toggle = useCallback(async (intent?: string) => {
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

        const activeGroupId = useTasksStore.getState().activeGroupId;

        try {
          const { data, error: fnError } = await supabase.functions.invoke('voice-command', {
            body: {
              audio: base64,
              mimeType: blob.type,
              current_group_id: activeGroupId,
              intent: intentRef.current,
            },
          });
          intentRef.current = undefined;
          if (!fnError && data?.cancelled) {
            reset();
            return;
          } else if (!fnError && data) {
            const actions = (data.actions ?? []) as Record<string, unknown>[];
            const hasAmbiguous = actions.some((a) => a.action === 'ambiguous');
            const realActions = actions.filter((a) => a.action !== 'ambiguous');

            if (hasAmbiguous && realActions.length === 0) {
              const ambiguousAction = actions.find((a) => a.action === 'ambiguous');
              setWarning((ambiguousAction?.message as string) ?? 'Could not understand command');
              return;
            }

            if (data.transcript) {
              useVoiceCommandStore.getState().setTranscribing(data.transcript as string);
            }
            if (realActions.length > 0) await executeActions(realActions);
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
      intentRef.current = intent;
      const source = intent === 'create_task' ? 'create_task' : intent === 'log_update' ? 'log_update' : 'global';
      setActiveSource(source as 'global' | 'create_task' | 'log_update');
      try {
        await startRecording();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Microphone access denied');
      }
    } else if (phase === 'done' || phase === 'warning' || phase === 'error') {
      reset();
    }
  }, [phase, isRecording, stopRecording, startRecording, addToast, reset, setPhase, setActiveSource, setDone, setWarning, setError]);

  const cancel = useCallback(() => {
    if (isRecording) cancelRecording();
    reset();
  }, [isRecording, cancelRecording, reset]);

  return {
    phase,
    transcript,
    summary,
    error,
    duration,
    isRecording,
    activeSource,
    toggle,
    cancel,
    reset,
  };
}

const VoiceCommandContext = createContext<ReturnType<typeof useVoiceCommandState> | null>(null);

export function VoiceCommandProvider({ children }: { children: ReactNode }) {
  const value = useVoiceCommandState();
  return <VoiceCommandContext.Provider value={value}>{children}</VoiceCommandContext.Provider>;
}

export function useVoiceCommand() {
  const ctx = useContext(VoiceCommandContext);
  if (!ctx) throw new Error('useVoiceCommand must be used within a VoiceCommandProvider');
  return ctx;
}
