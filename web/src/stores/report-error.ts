import type { PostgrestError } from '@supabase/supabase-js';
import { useToastStore } from './toast';

/**
 * Surfaces a failed mutation to the user.
 *
 * These store actions used to follow `if (!error && data) { set(...) }` with no
 * else branch, so an RLS rejection, expired session or dropped connection was a
 * completely silent no-op — the user believed the edit saved.
 *
 * Returns true when there was an error, so callers can `if (reportError(...)) return;`.
 */
export function reportError(error: PostgrestError | null, action: string): boolean {
  if (!error) return false;
  console.error(`${action} failed`, error);
  useToastStore.getState().addToast(`Could not ${action}. Please try again.`, 'error');
  return true;
}
