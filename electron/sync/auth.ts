import { shell } from 'electron';
import { getSupabaseClient, initSupabaseClient, destroySupabaseClient } from './supabase-client';
import { setSyncMode } from './mode';
import { wipeSqliteData, clearSyncQueue } from '../db';
import type { AuthUser } from '../../src/shared/types';

type AuthResolver = (user: AuthUser | null) => void;
let pendingAuthResolve: AuthResolver | null = null;

export async function startEmailAuth(email: string, password: string): Promise<{ user: AuthUser | null; error: string | null }> {
  const client = initSupabaseClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password });

  if (error) return { user: null, error: error.message };
  if (!data.user) return { user: null, error: 'No user returned' };

  return {
    user: { id: data.user.id, email: data.user.email ?? '' },
    error: null,
  };
}

export async function startEmailSignUp(email: string, password: string): Promise<{ user: AuthUser | null; error: string | null }> {
  const client = initSupabaseClient();
  const { data, error } = await client.auth.signUp({ email, password });

  if (error) return { user: null, error: error.message };
  if (!data.user) return { user: null, error: 'No user returned' };

  return {
    user: { id: data.user.id, email: data.user.email ?? '' },
    error: null,
  };
}

export async function startOAuthFlow(provider: 'google' | 'github' = 'google'): Promise<AuthUser | null> {
  const client = initSupabaseClient();

  const { data, error } = await client.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: 'focus-app://auth/callback',
      skipBrowserRedirect: true,
    },
  });

  if (error || !data.url) {
    console.error('[auth] OAuth URL generation failed:', error);
    return null;
  }

  shell.openExternal(data.url);

  return new Promise<AuthUser | null>((resolve) => {
    pendingAuthResolve = resolve;
    setTimeout(() => {
      if (pendingAuthResolve === resolve) {
        pendingAuthResolve = null;
        resolve(null);
      }
    }, 300_000);
  });
}

export async function handleAuthCallback(url: string): Promise<AuthUser | null> {
  try {
    const parsed = new URL(url);
    const params = new URLSearchParams(parsed.hash.slice(1) || parsed.search);

    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');

    if (!accessToken || !refreshToken) {
      const code = params.get('code');
      if (code) {
        const client = initSupabaseClient();
        const { data, error } = await client.auth.exchangeCodeForSession(code);
        if (error || !data.user) {
          console.error('[auth] Code exchange failed:', error);
          pendingAuthResolve?.(null);
          pendingAuthResolve = null;
          return null;
        }
        const user: AuthUser = { id: data.user.id, email: data.user.email ?? '' };
        pendingAuthResolve?.(user);
        pendingAuthResolve = null;
        return user;
      }
      pendingAuthResolve?.(null);
      pendingAuthResolve = null;
      return null;
    }

    const client = initSupabaseClient();
    const { data, error } = await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });

    if (error || !data.user) {
      console.error('[auth] setSession failed:', error);
      pendingAuthResolve?.(null);
      pendingAuthResolve = null;
      return null;
    }

    const user: AuthUser = { id: data.user.id, email: data.user.email ?? '' };
    pendingAuthResolve?.(user);
    pendingAuthResolve = null;
    return user;
  } catch (err) {
    console.error('[auth] handleAuthCallback error:', err);
    pendingAuthResolve?.(null);
    pendingAuthResolve = null;
    return null;
  }
}

export async function signOut(): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    await client.auth.signOut().catch(() => {});
  }
  destroySupabaseClient();
  clearSyncQueue();
  wipeSqliteData();
  setSyncMode('local');
}

export async function getAuthUser(): Promise<AuthUser | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const { data: { user } } = await client.auth.getUser();
  if (!user) return null;

  return { id: user.id, email: user.email ?? '' };
}

export async function refreshSession(): Promise<AuthUser | null> {
  const client = initSupabaseClient();

  const { data: { session } } = await client.auth.getSession();
  if (!session) return null;

  const { data: { user } } = await client.auth.getUser();
  if (!user) return null;

  return { id: user.id, email: user.email ?? '' };
}
