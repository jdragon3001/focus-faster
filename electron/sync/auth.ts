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

/**
 * Completes an OAuth sign-in from the `focus-app://` deep link.
 *
 * PKCE only, deliberately. Custom URL schemes are not exclusive on macOS or
 * Windows — any other locally installed app can also register `focus-app://` and
 * win the race for the redirect. Accepting `access_token`/`refresh_token`
 * straight out of that URL therefore handed whoever won the race a live session
 * (full account takeover). With PKCE, intercepting the redirect is not enough:
 * the `code` is worthless without the verifier held in this process.
 */
export async function handleAuthCallback(url: string): Promise<AuthUser | null> {
  const settle = (user: AuthUser | null): AuthUser | null => {
    pendingAuthResolve?.(user);
    pendingAuthResolve = null;
    return user;
  };

  try {
    const parsed = new URL(url);
    const params = new URLSearchParams(parsed.hash.slice(1) || parsed.search);

    if (params.get('access_token') || params.get('refresh_token')) {
      console.warn(
        '[auth] Ignoring implicit-flow tokens in callback URL; only PKCE is accepted.',
      );
    }

    const code = params.get('code');
    if (!code) {
      console.error('[auth] Callback contained no authorization code.');
      return settle(null);
    }

    const client = initSupabaseClient();
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    if (error || !data.user) {
      console.error('[auth] Code exchange failed:', error);
      return settle(null);
    }

    return settle({ id: data.user.id, email: data.user.email ?? '' });
  } catch (err) {
    console.error('[auth] handleAuthCallback error:', err);
    return settle(null);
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
