import { vi } from 'vitest';

type ChainResult = { data: unknown; error: unknown; count?: number };

const PASSTHROUGH = [
  'select', 'insert', 'update', 'delete', 'upsert',
  'eq', 'neq', 'in', 'is', 'not', 'gt', 'gte', 'lt', 'lte', 'or',
  'order', 'range', 'limit',
] as const;

/**
 * Builds a chainable Supabase query mock: every method returns the chain
 * itself, and the chain is directly awaitable (thenable) for call sites that
 * never reach `.single()` (e.g. plain `.delete().eq(id)`), while
 * `.single()` / `.maybeSingle()` resolve to `result` for call sites that do.
 *
 * Override `chain.then` per-test to delay resolution (simulating an
 * out-of-order network response) — see the "stale response" tests.
 */
export function makeSupabaseChain(result: ChainResult): Record<string, unknown> {
  const chain: Record<string, unknown> = {};
  for (const method of PASSTHROUGH) {
    chain[method] = vi.fn().mockReturnValue(chain);
  }
  chain.single = vi.fn().mockResolvedValue(result);
  chain.maybeSingle = vi.fn().mockResolvedValue(result);
  chain.then = (resolve: (v: ChainResult) => unknown) => resolve(result);
  return chain;
}
