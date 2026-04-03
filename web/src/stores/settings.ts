import { create } from 'zustand';
import { api } from '../lib/api';

interface SettingsState {
  settings: Record<string, unknown>;
  loaded: boolean;
  fetchSettings: () => Promise<void>;
  updateSetting: (key: string, value: unknown) => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: {},
  loaded: false,

  fetchSettings: async () => {
    const res = await api.get<Record<string, unknown>>('/settings');
    if (res.success && res.data) {
      set({ settings: res.data, loaded: true });
    }
  },

  updateSetting: async (key, value) => {
    const previous = get().settings;
    set({ settings: { ...previous, [key]: value } });
    const res = await api.put('/settings', { [key]: value });
    if (!res.success) {
      set({ settings: previous });
    }
  },
}));
