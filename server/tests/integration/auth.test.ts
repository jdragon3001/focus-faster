import { describe, it, expect, beforeEach } from 'vitest';
import { createTestApp, uniqueIp, authHeaders, jsonBody } from '../helpers.js';
import type { TestContext } from '../helpers.js';

describe('auth routes', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  // ---- Register ----

  it('POST /auth/register → 201 with tokens', async () => {
    const ip = uniqueIp();
    const res = await ctx.app.request('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: jsonBody({ email: 'new@example.com', password: 'securePass1' }),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as { success: boolean; data: { accessToken: string; refreshToken: string; user: { email: string } } };
    expect(body.success).toBe(true);
    expect(body.data.accessToken).toBeTruthy();
    expect(body.data.refreshToken).toBeTruthy();
    expect(body.data.user.email).toBe('new@example.com');
  });

  it('POST /auth/register with duplicate email → 409', async () => {
    const ip = uniqueIp();
    const headers = { 'Content-Type': 'application/json', 'x-forwarded-for': ip };

    await ctx.app.request('/auth/register', {
      method: 'POST',
      headers,
      body: jsonBody({ email: 'dupe@example.com', password: 'password123' }),
    });

    const res = await ctx.app.request('/auth/register', {
      method: 'POST',
      headers,
      body: jsonBody({ email: 'dupe@example.com', password: 'password123' }),
    });

    expect(res.status).toBe(409);
    const body = await res.json() as { success: boolean; error: string };
    expect(body.success).toBe(false);
    expect(body.error).toMatch(/unable to create account/i);
  });

  it('POST /auth/register with missing password → 400', async () => {
    const ip = uniqueIp();
    const res = await ctx.app.request('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: jsonBody({ email: 'incomplete@example.com' }),
    });

    expect(res.status).toBe(400);
  });

  it('POST /auth/register with missing email → 400', async () => {
    const ip = uniqueIp();
    const res = await ctx.app.request('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: jsonBody({ password: 'password123' }),
    });

    expect(res.status).toBe(400);
  });

  it('POST /auth/register with short password → 400', async () => {
    const ip = uniqueIp();
    const res = await ctx.app.request('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: jsonBody({ email: 'short@example.com', password: 'abc' }),
    });

    expect(res.status).toBe(400);
    const body = await res.json() as { error: string };
    expect(body.error).toMatch(/8 characters/i);
  });

  it('POST /auth/register with invalid email format → 400', async () => {
    const ip = uniqueIp();
    const res = await ctx.app.request('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: jsonBody({ email: 'not-an-email', password: 'password123' }),
    });

    expect(res.status).toBe(400);
    const body = await res.json() as { error: string };
    expect(body.error).toMatch(/email/i);
  });

  // ---- Login ----

  it('POST /auth/login with correct credentials → 200 + tokens', async () => {
    // Register first with a fresh IP to avoid rate-limit collision
    const regIp = uniqueIp();
    await ctx.app.request('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': regIp },
      body: jsonBody({ email: 'logintest@example.com', password: 'password123' }),
    });

    const loginIp = uniqueIp();
    const res = await ctx.app.request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': loginIp },
      body: jsonBody({ email: 'logintest@example.com', password: 'password123' }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { success: boolean; data: { accessToken: string; refreshToken: string } };
    expect(body.success).toBe(true);
    expect(body.data.accessToken).toBeTruthy();
    expect(body.data.refreshToken).toBeTruthy();
  });

  it('POST /auth/login with wrong password → 401', async () => {
    const ip = uniqueIp();
    const res = await ctx.app.request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: jsonBody({ email: ctx.email, password: 'wrongpassword' }),
    });

    expect(res.status).toBe(401);
    const body = await res.json() as { error: string };
    expect(body.error).toMatch(/invalid email or password/i);
  });

  it('POST /auth/login with non-existent email → 401', async () => {
    const ip = uniqueIp();
    const res = await ctx.app.request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: jsonBody({ email: 'ghost@example.com', password: 'password123' }),
    });

    expect(res.status).toBe(401);
    const body = await res.json() as { error: string };
    // Must NOT reveal whether email exists (prevent enumeration)
    expect(body.error).toMatch(/invalid email or password/i);
  });

  // ---- Refresh ----

  it('POST /auth/refresh → new token pair', async () => {
    const ip = uniqueIp();
    const res = await ctx.app.request('/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: jsonBody({ refreshToken: ctx.refreshToken }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { success: boolean; data: { accessToken: string; refreshToken: string } };
    expect(body.success).toBe(true);
    expect(body.data.accessToken).toBeTruthy();
    // The new refresh token should be different (token rotation)
    expect(body.data.refreshToken).toBeTruthy();
    expect(body.data.refreshToken).not.toBe(ctx.refreshToken);
  });

  it('POST /auth/refresh with revoked token → 401', async () => {
    const ip = uniqueIp();
    // First refresh rotates the token
    await ctx.app.request('/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: jsonBody({ refreshToken: ctx.refreshToken }),
    });

    // Reusing the original (now revoked) token should fail
    const ip2 = uniqueIp();
    const res = await ctx.app.request('/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip2 },
      body: jsonBody({ refreshToken: ctx.refreshToken }),
    });

    expect(res.status).toBe(401);
  });

  it('POST /auth/refresh with missing token → 400', async () => {
    const ip = uniqueIp();
    const res = await ctx.app.request('/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      body: jsonBody({}),
    });

    expect(res.status).toBe(400);
  });

  // ---- Logout ----

  it('POST /auth/logout revokes the refresh token', async () => {
    const logoutIp = uniqueIp();
    const logoutRes = await ctx.app.request('/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': logoutIp },
      body: jsonBody({ refreshToken: ctx.refreshToken }),
    });
    expect(logoutRes.status).toBe(200);

    // Now the old refresh token must be invalid
    const refreshIp = uniqueIp();
    const refreshRes = await ctx.app.request('/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': refreshIp },
      body: jsonBody({ refreshToken: ctx.refreshToken }),
    });
    expect(refreshRes.status).toBe(401);
  });

  it('POST /auth/logout-all revokes all user tokens', async () => {
    // Issue a second refresh token by logging in again
    const loginIp = uniqueIp();
    const loginRes = await ctx.app.request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': loginIp },
      body: jsonBody({ email: ctx.email, password: 'password123' }),
    });
    const loginBody = await loginRes.json() as { data: { refreshToken: string } };
    const secondRefreshToken = loginBody.data.refreshToken;

    // Logout-all using the access token
    const logoutAllRes = await ctx.app.request('/auth/logout-all', {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
    });
    expect(logoutAllRes.status).toBe(200);

    // Both tokens should now be invalid
    const ip1 = uniqueIp();
    const r1 = await ctx.app.request('/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip1 },
      body: jsonBody({ refreshToken: ctx.refreshToken }),
    });
    expect(r1.status).toBe(401);

    const ip2 = uniqueIp();
    const r2 = await ctx.app.request('/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip2 },
      body: jsonBody({ refreshToken: secondRefreshToken }),
    });
    expect(r2.status).toBe(401);
  });

  // ---- GET /auth/me ----

  it('GET /auth/me with valid token → user data', async () => {
    const res = await ctx.app.request('/auth/me', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { success: boolean; data: { id: string; email: string } };
    expect(body.success).toBe(true);
    expect(body.data.id).toBe(ctx.userId);
    expect(body.data.email).toBe(ctx.email);
  });

  it('GET /auth/me with no token → 401', async () => {
    const res = await ctx.app.request('/auth/me', {
      method: 'GET',
    });
    expect(res.status).toBe(401);
  });

  it('GET /auth/me with invalid token → 401', async () => {
    const res = await ctx.app.request('/auth/me', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer this.is.not.valid',
        'x-forwarded-for': uniqueIp(),
      },
    });
    expect(res.status).toBe(401);
  });

  it('GET /auth/me with token signed by wrong secret → 401', async () => {
    // Create a token signed with a different secret
    const { sign } = await import('hono/jwt');
    const now = Math.floor(Date.now() / 1000);
    const badToken = await sign({ sub: ctx.userId, email: ctx.email, iat: now, exp: now + 900 }, 'wrong-secret', 'HS256');

    const res = await ctx.app.request('/auth/me', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${badToken}`,
        'x-forwarded-for': uniqueIp(),
      },
    });
    expect(res.status).toBe(401);
  });
});
