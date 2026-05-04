import { create } from 'zustand';

export type VoiceCommandPhase =
  | 'idle'
  | 'recording'
  | 'transcribing'
  | 'analyzing'
  | 'done'
  | 'error';

interface VoiceCommandState {
  phase: VoiceCommandPhase;
  transcript: string | null;
  summary: string | null;
  error: string | null;
  commandId: string | null;

  setPhase: (phase: VoiceCommandPhase) => void;
  setTranscribing: (transcript?: string) => void;
  setAnalyzing: (commandId: string, transcript: string) => void;
  setDone: (summary: string) => void;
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

  setPhase: (phase) => set({ phase }),

  setTranscribing: (transcript) => set({ phase: 'transcribing', transcript: transcript ?? null }),

  setAnalyzing: (commandId, transcript) => set({
    phase: 'analyzing',
    commandId,
    transcript,
  }),

  setDone: (summary) => set({ phase: 'done', summary }),

  setError: (error) => set({ phase: 'error', error }),

  reset: () => set({
    phase: 'idle',
    transcript: null,
    summary: null,
    error: null,
    commandId: null,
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
