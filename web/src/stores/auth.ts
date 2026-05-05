import { create } from 'zustand';
import { supabase } from '../lib/supabase';
import type { User } from '../types';
import type { AuthChangeEvent } from '@supabase/supabase-js';

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;

  login: (email: string, password: string) => Promise<string | null>;
  register: (email: string, password: string, displayName?: string) => Promise<string | null>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
  initialize: () => () => void;
}

function mapUser(supaUser: { id: string; email?: string; user_metadata?: Record<string, unknown> }): User {
  return {
    id: supaUser.id,
    email: supaUser.email ?? '',
    displayName: (supaUser.user_metadata?.display_name as string) ?? null,
  };
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  isLoading: true,

  login: async (email, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return error.message;
    if (data.user) {
      set({ user: mapUser(data.user), isAuthenticated: true });
    }
    return null;
  },

  register: async (email, password, displayName) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { display_name: displayName ?? null } },
    });
    if (error) return error.message;
    if (data.user) {
      set({ user: mapUser(data.user), isAuthenticated: true });
    }
    return null;
  },

  logout: async () => {
    await supabase.auth.signOut();
    set({ user: null, isAuthenticated: false });
  },

  checkAuth: async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      set({ user: mapUser(user), isAuthenticated: true, isLoading: false });
    } else {
      set({ user: null, isAuthenticated: false, isLoading: false });
    }
  },

  initialize: () => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event: AuthChangeEvent, session) => {
        if (session?.user) {
          set({ user: mapUser(session.user), isAuthenticated: true, isLoading: false });
        } else {
          set({ user: null, isAuthenticated: false, isLoading: false });
        }
      }
    );
    return () => subscription.unsubscribe();
  },
}));
