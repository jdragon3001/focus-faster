import { create } from 'zustand';
import type { AppState } from '../shared/types';
import { ipc } from './ipc';

export const useStore = create<AppState>(() => ({
  currentTaskId: null,
  activeSession: null,
  tasks: [],
  groups: [],
  activeGroupId: null,
  overlayMode: 'hidden',
  overlayPosition: { x: 24, y: 24 },
  isRecording: false,
  isTranscribing: false,
  syncMode: 'local',
  syncStatus: 'idle',
  authUser: null,
}));

export async function initStore(): Promise<void> {
  const state = await ipc.getState();
  useStore.setState(state);
  ipc.onStateUpdate((newState) => useStore.setState(newState));
}
