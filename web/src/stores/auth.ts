import { create } from 'zustand';
import { api, setTokens, clearTokens, hasTokens } from '../lib/api';
import type { User } from '../types';

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;

  login: (email: string, password: string) => Promise<string | null>;
  register: (email: string, password: string, displayName?: string) => Promise<string | null>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  isLoading: true,

  login: async (email, password) => {
    const res = await api.post<{ user: User; accessToken: string; refreshToken: string }>('/auth/login', { email, password });
    if (res.success && res.data) {
      setTokens(res.data.accessToken, res.data.refreshToken);
      set({ user: res.data.user, isAuthenticated: true });
      return null;
    }
    return res.error ?? 'Login failed';
  },

  register: async (email, password, displayName) => {
    const res = await api.post<{ user: User; accessToken: string; refreshToken: string }>('/auth/register', { email, password, displayName });
    if (res.success && res.data) {
      setTokens(res.data.accessToken, res.data.refreshToken);
      set({ user: res.data.user, isAuthenticated: true });
      return null;
    }
    return res.error ?? 'Registration failed';
  },

  logout: async () => {
    await api.post('/auth/logout', { refreshToken: localStorage.getItem('focus_refresh_token') }).catch(() => {});
    clearTokens();
    set({ user: null, isAuthenticated: false });
  },

  checkAuth: async () => {
    if (!hasTokens()) {
      set({ isLoading: false });
      return;
    }
    const res = await api.get<User>('/auth/me');
    if (res.success && res.data) {
      set({ user: res.data, isAuthenticated: true, isLoading: false });
    } else {
      clearTokens();
      set({ user: null, isAuthenticated: false, isLoading: false });
    }
  },
}));
