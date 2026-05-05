import { create } from 'zustand';
import { supabase } from '../lib/supabase';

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
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { data } = await supabase
      .from('user_settings')
      .select('settings')
      .eq('user_id', user.id)
      .single();

    if (data) {
      set({ settings: data.settings as Record<string, unknown>, loaded: true });
    } else {
      set({ loaded: true });
    }
  },

  updateSetting: async (key, value) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const previous = get().settings;
    const updated = { ...previous, [key]: value };
    set({ settings: updated });

    const { error } = await supabase
      .from('user_settings')
      .upsert({ user_id: user.id, settings: updated as unknown as Record<string, never> });

    if (error) {
      set({ settings: previous });
    }
  },
}));
