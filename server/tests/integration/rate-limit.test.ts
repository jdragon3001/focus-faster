import { describe, it, expect, beforeEach } from 'vitest';
import { createTestApp, uniqueIp, jsonBody } from '../helpers.js';
import type { TestContext } from '../helpers.js';

/**
 * Rate limiter tests.
 *
 * The rate limiter uses a module-level Map keyed by IP address. Each test
 * uses a unique IP (via uniqueIp()) so tests are fully isolated from each
 * other even within the same process.
 *
 * authLimiter: 5 requests / minute / IP
 * apiLimiter:  120 requests / minute / IP
 */

describe('rate limiting', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  it('auth limiter allows 5 requests then blocks the 6th with 429', async () => {
    // Use a single fresh IP for all 6 requests in this test
    const ip = uniqueIp();
    const headers = { 'Content-Type': 'application/json', 'x-forwarded-for': ip };
    const body = jsonBody({ email: 'ratelimit@example.com', password: 'wrongpass' });

    const results: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await ctx.app.request('/auth/login', {
        method: 'POST',
        headers,
        body,
      });
      results.push(res.status);
    }

    // First 5: either 401 (wrong creds) or 400 (validation)
    // They must NOT be 429
    for (let i = 0; i < 5; i++) {
      expect(results[i]).not.toBe(429);
    }

    // 6th must be 429
    expect(results[5]).toBe(429);
  });

  it('auth limiter is per-IP — different IPs have independent limits', async () => {
    const ip1 = uniqueIp();
    const ip2 = uniqueIp();

    // Exhaust ip1's limit
    for (let i = 0; i < 5; i++) {
      await ctx.app.request('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip1 },
        body: jsonBody({ email: 'test@example.com', password: 'wrong' }),
      });
    }

    // ip2 should still be allowed (not 429)
    const res = await ctx.app.request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip2 },
      body: jsonBody({ email: 'test@example.com', password: 'wrong' }),
    });
    expect(res.status).not.toBe(429);
  });

  it('rate limited response has success: false error message', async () => {
    const ip = uniqueIp();
    const headers = { 'Content-Type': 'application/json', 'x-forwarded-for': ip };

    for (let i = 0; i < 5; i++) {
      await ctx.app.request('/auth/login', {
        method: 'POST',
        headers,
        body: jsonBody({ email: 'x@x.com', password: 'wrong' }),
      });
    }

    const res = await ctx.app.request('/auth/login', {
      method: 'POST',
      headers,
      body: jsonBody({ email: 'x@x.com', password: 'wrong' }),
    });

    expect(res.status).toBe(429);
    const body = await res.json() as { success: boolean; error: string };
    expect(body.success).toBe(false);
    expect(body.error).toMatch(/too many requests/i);
  });

  it('auth and API limiters are independent — POST /tasks is not blocked by auth limit exhaustion', async () => {
    const ip = uniqueIp();

    // Exhaust the auth limiter for this IP
    for (let i = 0; i < 5; i++) {
      await ctx.app.request('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
        body: jsonBody({ email: 'x@x.com', password: 'wrong' }),
      });
    }

    // /auth/login should now be rate-limited
    const authRes = await ctx.app.request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: jsonBody({ email: 'x@x.com', password: 'wrong' }),
    });
    expect(authRes.status).toBe(429);

    // But the general API endpoint (/tasks) should still work with the same IP
    const tasksRes = await ctx.app.request('/tasks', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${ctx.accessToken}`,
        'x-forwarded-for': ip,
      },
    });
    // Should get 200 (or 401 if token expired), but NOT 429
    expect(tasksRes.status).not.toBe(429);
  });
});
