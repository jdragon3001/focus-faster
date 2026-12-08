import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Configured through SUPABASE_URL and SUPABASE_ANON_KEY (loaded from .env or
// ~/.focus-faster.env). Read lazily so dotenv has run first. The anon key is a
// public client key; Row Level Security is what protects the data.
export function getSupabaseUrl(): string {
  const url = process.env.SUPABASE_URL;
  if (!url) throw new Error('SUPABASE_URL is not set (see .env.example)');
  return url;
}

function getSupabaseAnonKey(): string {
  const key = process.env.SUPABASE_ANON_KEY;
  if (!key) throw new Error('SUPABASE_ANON_KEY is not set (see .env.example)');
  return key;
}

let client: SupabaseClient | null = null;

interface TokenStore {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

let tokenStore: TokenStore | null = null;

export function setTokenStore(store: TokenStore): void {
  tokenStore = store;
}

export function initSupabaseClient(): SupabaseClient {
  if (client) return client;

  const storage: TokenStore = {
    getItem: (key) => tokenStore?.getItem(key) ?? null,
    setItem: (key, value) => tokenStore?.setItem(key, value),
    removeItem: (key) => tokenStore?.removeItem(key),
  };

  client = createClient(getSupabaseUrl(), getSupabaseAnonKey(), {
    auth: {
      storage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
      // Required: the OAuth redirect lands on the `focus-app://` custom scheme,
      // which any other locally installed app can also claim. PKCE means an
      // intercepted redirect is useless without the verifier held in this
      // process. handleAuthCallback rejects implicit-flow tokens outright.
      flowType: 'pkce',
    },
  });

  return client;
}

export function getSupabaseClient(): SupabaseClient | null {
  return client;
}

export function destroySupabaseClient(): void {
  client = null;
}
