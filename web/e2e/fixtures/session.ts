import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * supabase-js's storage key is derived from the project URL's hostname
 * (`sb-<project-ref>-auth-token`). Reading it from web/.env instead of
 * hardcoding the ref keeps this in sync if the Supabase project ever changes.
 */
function readSupabaseUrl(): string {
  const envPath = resolve(__dirname, '../../.env');
  const content = readFileSync(envPath, 'utf8');
  const match = content.match(/^VITE_SUPABASE_URL=(.+)$/m);
  if (!match) throw new Error(`VITE_SUPABASE_URL not found in ${envPath}`);
  return match[1].trim();
}

const SUPABASE_URL = readSupabaseUrl();
const PROJECT_REF = new URL(SUPABASE_URL).hostname.split('.')[0];

export const AUTH_STORAGE_KEY = `sb-${PROJECT_REF}-auth-token`;

export const FAKE_USER = {
  id: '11111111-1111-4111-8111-111111111111',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'e2e@example.com',
  phone: '',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: { display_name: 'E2E Tester' },
  identities: [] as unknown[],
  created_at: '2024-01-01T00:00:00.000Z',
  updated_at: '2024-01-01T00:00:00.000Z',
  is_anonymous: false,
};

/** A session that's always ~1h from expiry so supabase-js never needs to refresh it during a test. */
export function fakeSession() {
  const nowSeconds = Math.floor(Date.now() / 1000);
  return {
    access_token: 'e2e-fake-access-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: nowSeconds + 3600,
    refresh_token: 'e2e-fake-refresh-token',
    user: FAKE_USER,
  };
}
