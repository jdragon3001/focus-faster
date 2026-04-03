import { describe, it, expect, beforeEach } from 'vitest';
import { createTestApp, authHeaders, jsonBody } from '../helpers.js';
import type { TestContext } from '../helpers.js';

describe('settings routes', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  it('GET /settings → empty object initially', async () => {
    const res = await ctx.app.request('/settings', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { success: boolean; data: Record<string, unknown> };
    expect(body.success).toBe(true);
    expect(body.data).toEqual({});
  });

  it('PUT /settings → stores and returns merged settings', async () => {
    const res = await ctx.app.request('/settings', {
      method: 'PUT',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ theme: 'dark', volume: 80 }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { success: boolean; data: { theme: string; volume: number } };
    expect(body.success).toBe(true);
    expect(body.data.theme).toBe('dark');
    expect(body.data.volume).toBe(80);
  });

  it('PUT /settings merges with existing settings (does not overwrite)', async () => {
    await ctx.app.request('/settings', {
      method: 'PUT',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ theme: 'dark', volume: 80 }),
    });

    // Second PUT should merge, not replace
    await ctx.app.request('/settings', {
      method: 'PUT',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ shortcuts: true }),
    });

    const getRes = await ctx.app.request('/settings', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const body = await getRes.json() as { data: { theme?: string; volume?: number; shortcuts?: boolean } };
    // All three keys should be present
    expect(body.data.theme).toBe('dark');
    expect(body.data.volume).toBe(80);
    expect(body.data.shortcuts).toBe(true);
  });

  it('PUT /settings → later value overwrites earlier for same key', async () => {
    await ctx.app.request('/settings', {
      method: 'PUT',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ theme: 'dark' }),
    });

    await ctx.app.request('/settings', {
      method: 'PUT',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ theme: 'light' }),
    });

    const getRes = await ctx.app.request('/settings', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const body = await getRes.json() as { data: { theme: string } };
    expect(body.data.theme).toBe('light');
  });

  it('POST /settings/reset → clears to empty object', async () => {
    await ctx.app.request('/settings', {
      method: 'PUT',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ theme: 'dark' }),
    });

    const resetRes = await ctx.app.request('/settings/reset', {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
    });
    expect(resetRes.status).toBe(200);
    const resetBody = await resetRes.json() as { data: Record<string, unknown> };
    expect(resetBody.data).toEqual({});

    // Confirm GET also returns empty
    const getRes = await ctx.app.request('/settings', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const body = await getRes.json() as { data: Record<string, unknown> };
    expect(body.data).toEqual({});
  });

  it('PUT with corrupted existing settings → safe parse falls back gracefully', async () => {
    // Directly corrupt the DB row by accessing getDb() after test app setup
    const { getDb } = await import('../../src/db/connection.js');
    const db = getDb();
    // Insert a corrupted settings row
    db.prepare('INSERT INTO user_settings (user_id, settings) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET settings = ?')
      .run(ctx.userId, 'NOT_VALID_JSON', 'NOT_VALID_JSON');

    // PUT should parse the corrupt value safely, treat it as {}, and merge
    const res = await ctx.app.request('/settings', {
      method: 'PUT',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ recovered: true }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { data: { recovered: boolean } };
    expect(body.data.recovered).toBe(true);
  });

  it('GET /settings requires auth → 401', async () => {
    const res = await ctx.app.request('/settings', { method: 'GET' });
    expect(res.status).toBe(401);
  });
});
