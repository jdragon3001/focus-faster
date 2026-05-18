import { create } from 'zustand';

export type VoiceCommandPhase =
  | 'idle'
  | 'recording'
  | 'transcribing'
  | 'analyzing'
  | 'done'
  | 'warning'
  | 'error';

export type VoiceCommandSource = 'global' | 'create_task' | 'log_update' | null;

interface VoiceCommandState {
  phase: VoiceCommandPhase;
  transcript: string | null;
  summary: string | null;
  error: string | null;
  commandId: string | null;
  activeSource: VoiceCommandSource;

  setPhase: (phase: VoiceCommandPhase) => void;
  setActiveSource: (source: VoiceCommandSource) => void;
  setTranscribing: (transcript?: string) => void;
  setAnalyzing: (commandId: string, transcript: string) => void;
  setDone: (summary: string) => void;
  setWarning: (summary: string) => void;
  setError: (error: string) => void;
  reset: () => void;
  handleCommandResult: (data: { commandId: string; summary: string }) => void;
  handleCommandError: (data: { commandId: string; message: string }) => void;
}

export const useVoiceCommandStore = create<VoiceCommandState>((set, get) => ({
  phase: 'idle',
  transcript: null,
  summary: null,
  error: null,
  commandId: null,
  activeSource: null,

  setPhase: (phase) => set({ phase }),
  setActiveSource: (source) => set({ activeSource: source }),

  setTranscribing: (transcript) => set({ phase: 'transcribing', transcript: transcript ?? null }),

  setAnalyzing: (commandId, transcript) => set({
    phase: 'analyzing',
    commandId,
    transcript,
  }),

  setDone: (summary) => set({ phase: 'done', summary }),

  setWarning: (summary) => set({ phase: 'warning', summary }),

  setError: (error) => set({ phase: 'error', error }),

  reset: () => set({
    phase: 'idle',
    transcript: null,
    summary: null,
    error: null,
    commandId: null,
    activeSource: null,
  }),

  handleCommandResult: (data) => {
    const state = get();
    if (state.commandId === data.commandId || state.phase === 'analyzing') {
      set({ phase: 'done', summary: data.summary });
    }
  },

  handleCommandError: (data) => {
    const state = get();
    if (state.commandId === data.commandId || state.phase === 'analyzing') {
      set({ phase: 'error', error: data.message });
    }
  },
}));
