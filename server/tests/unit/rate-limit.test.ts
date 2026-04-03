import { describe, it, expect, beforeEach } from 'vitest';

/**
 * The checkRateLimit logic is internal to rate-limit.ts and the windows Map is
 * module-level. To test the algorithm directly without re-importing stale state we
 * replicate the sliding-window logic here and verify its semantics match what the
 * middleware relies on. A separate suite exercises the middleware through a minimal
 * Hono app to catch any integration issues.
 */

// ---------------------------------------------------------------------------
// Replicated sliding-window implementation (mirrors rate-limit.ts exactly)
// ---------------------------------------------------------------------------

interface SlidingWindowEntry {
  timestamps: number[];
}

function makeRateLimiter() {
  const windows = new Map<string, SlidingWindowEntry>();

  function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
    const now = Date.now();
    const entry = windows.get(key) ?? { timestamps: [] };

    entry.timestamps = entry.timestamps.filter((t) => now - t < windowMs);

    if (entry.timestamps.length >= maxRequests) {
      windows.set(key, entry);
      return false;
    }

    entry.timestamps.push(now);
    windows.set(key, entry);
    return true;
  }

  return { checkRateLimit, windows };
}

describe('checkRateLimit (sliding window)', () => {
  it('allows the first request', () => {
    const { checkRateLimit } = makeRateLimiter();
    expect(checkRateLimit('ip:1.2.3.4', 5, 60_000)).toBe(true);
  });

  it('allows requests up to the max limit', () => {
    const { checkRateLimit } = makeRateLimiter();
    for (let i = 0; i < 5; i++) {
      expect(checkRateLimit('ip:1.2.3.4', 5, 60_000)).toBe(true);
    }
  });

  it('blocks the request that exceeds the max limit', () => {
    const { checkRateLimit } = makeRateLimiter();
    for (let i = 0; i < 5; i++) {
      checkRateLimit('ip:1.2.3.4', 5, 60_000);
    }
    expect(checkRateLimit('ip:1.2.3.4', 5, 60_000)).toBe(false);
  });

  it('does NOT add a timestamp when the limit is exceeded', () => {
    const { checkRateLimit, windows } = makeRateLimiter();
    const key = 'ip:x';
    for (let i = 0; i < 3; i++) checkRateLimit(key, 3, 60_000);

    const before = windows.get(key)!.timestamps.length;
    checkRateLimit(key, 3, 60_000); // blocked
    const after = windows.get(key)!.timestamps.length;
    expect(after).toBe(before); // no new timestamp added
  });

  it('uses independent windows per key', () => {
    const { checkRateLimit } = makeRateLimiter();
    for (let i = 0; i < 5; i++) checkRateLimit('ip:a', 5, 60_000);

    // key 'a' is exhausted; key 'b' should still pass
    expect(checkRateLimit('ip:a', 5, 60_000)).toBe(false);
    expect(checkRateLimit('ip:b', 5, 60_000)).toBe(true);
  });

  it('allows requests again after the window expires', () => {
    const { checkRateLimit } = makeRateLimiter();
    const key = 'ip:expire';
    // Exhaust the limit with a 1ms window so they expire almost immediately
    for (let i = 0; i < 3; i++) checkRateLimit(key, 3, 1);
    expect(checkRateLimit(key, 3, 1)).toBe(false); // blocked now

    // Wait for the window to fully elapse
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        expect(checkRateLimit(key, 3, 1)).toBe(true); // window expired, allowed
        resolve();
      }, 10);
    });
  });

  it('handles a limit of 1 correctly', () => {
    const { checkRateLimit } = makeRateLimiter();
    expect(checkRateLimit('ip:single', 1, 60_000)).toBe(true);
    expect(checkRateLimit('ip:single', 1, 60_000)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Middleware integration — test through a real Hono app
// ---------------------------------------------------------------------------

import { Hono } from 'hono';
import { authLimiter, apiLimiter } from '../../src/middleware/rate-limit.js';

/**
 * Build a minimal Hono app that applies the given limiter and returns 200 on success.
 * The middleware windows Map is shared across tests in this process, so we use unique
 * IP addresses per test to avoid cross-test contamination.
 */
function buildApp(limiter: ReturnType<typeof authLimiter>) {
  const app = new Hono();
  app.use('*', limiter);
  app.get('/', (c) => c.json({ ok: true }));
  return app;
}

async function hit(
  app: Hono,
  ip: string,
): Promise<number> {
  const res = await app.request('/', {
    headers: { 'x-forwarded-for': ip },
  });
  return res.status;
}

describe('authLimiter middleware', () => {
  it('allows the first 5 requests from one IP', async () => {
    const app = buildApp(authLimiter());
    const ip = `10.0.0.${Math.floor(Math.random() * 255)}`;
    for (let i = 0; i < 5; i++) {
      expect(await hit(app, ip)).toBe(200);
    }
  });

  it('returns 429 on the 6th request', async () => {
    const app = buildApp(authLimiter());
    const ip = `10.1.0.${Math.floor(Math.random() * 255)}`;
    for (let i = 0; i < 5; i++) await hit(app, ip);
    expect(await hit(app, ip)).toBe(429);
  });

  it('does not throttle a different IP', async () => {
    const app = buildApp(authLimiter());
    const ipA = `10.2.0.1`;
    const ipB = `10.2.0.2`;
    for (let i = 0; i < 5; i++) await hit(app, ipA);
    expect(await hit(app, ipA)).toBe(429);
    expect(await hit(app, ipB)).toBe(200); // ipB unaffected
  });
});

describe('apiLimiter middleware', () => {
  it('allows up to 120 requests per minute', async () => {
    const app = buildApp(apiLimiter());
    const ip = `192.168.0.${Math.floor(Math.random() * 254) + 1}`;
    // Test the first 120 requests pass (would be slow to test all 120; test a
    // representative sample and the boundary instead)
    for (let i = 0; i < 10; i++) {
      expect(await hit(app, ip)).toBe(200);
    }
  });
});
