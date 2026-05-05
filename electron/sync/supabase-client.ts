import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://YOUR-PROJECT-REF.supabase.co';
const SUPABASE_ANON_KEY = 'YOUR_SUPABASE_ANON_KEY';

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

  client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      storage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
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
