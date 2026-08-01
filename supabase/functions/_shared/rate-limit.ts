import { createServiceClient } from './supabase.ts';
import { getCorsHeaders } from './cors.ts';

const WINDOW_SECONDS = 300; // 5 minutes

export interface RateLimitResult {
  allowed: boolean;
  retryAfter: number; // seconds
}

/**
 * Per-user sliding-window rate limit backed by the `rate_limit_events` table
 * (see supabase/migrations/20260725000000_harden_data_integrity.sql, applied).
 *
 * Fails OPEN on any infrastructure error: a limiter bug must never take down
 * transcription or the other functions it guards.
 */
export async function checkRateLimit(userId: string, fnName: string, limit: number): Promise<RateLimitResult> {
  try {
    const service = createServiceClient();
    const windowStart = new Date(Date.now() - WINDOW_SECONDS * 1000).toISOString();

    const { count, error } = await service
      .from('rate_limit_events')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('fn_name', fnName)
      .gte('created_at', windowStart);

    if (error) throw error;
    if ((count ?? 0) >= limit) return { allowed: false, retryAfter: WINDOW_SECONDS };

    const { error: insertError } = await service.from('rate_limit_events').insert({ user_id: userId, fn_name: fnName });
    if (insertError) throw insertError;

    // ponytail: opportunistic cleanup instead of a cron job (migrations aren't ours to own
    // here) — bounds table growth without an extra scheduled dependency. Upgrade to a
    // pg_cron sweep in the migration if this table's write volume ever makes that matter.
    if (Math.random() < 0.05) {
      service.from('rate_limit_events').delete().lt('created_at', windowStart)
        .then(undefined, (err: unknown) => console.error('[rate-limit] cleanup failed:', err));
    }

    return { allowed: true, retryAfter: 0 };
  } catch (err) {
    console.error(`[rate-limit] check failed for ${fnName}, failing open:`, err);
    return { allowed: true, retryAfter: 0 };
  }
}

export function rateLimitResponse(req: Request, retryAfter: number): Response {
  const corsHeaders = getCorsHeaders(req.headers.get('origin'));
  return new Response(
    JSON.stringify({ error: 'Too many requests. Please slow down and try again shortly.', retry_after: retryAfter }),
    {
      status: 429,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Retry-After': String(retryAfter) },
    },
  );
}
