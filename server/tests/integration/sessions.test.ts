import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createTestApp, authHeaders, jsonBody } from '../helpers.js';
import type { TestContext } from '../helpers.js';

// generateSessionSummary makes real Anthropic API calls — mock it globally
vi.mock('../../src/services/claude.js', () => ({
  generateSessionSummary: vi.fn().mockResolvedValue(null),
  analyzeTranscript: vi.fn().mockResolvedValue(null),
  setAnthropicKey: vi.fn(),
}));

async function createTask(ctx: TestContext, title = 'Task'): Promise<string> {
  const res = await ctx.app.request('/tasks', {
    method: 'POST',
    headers: authHeaders(ctx.accessToken),
    body: jsonBody({ title }),
  });
  const body = await res.json() as { data: { id: string } };
  return body.data.id;
}

async function startSession(ctx: TestContext, taskId: string): Promise<{ id: string; started_at: string; ended_at: string | null }> {
  const res = await ctx.app.request(`/tasks/${taskId}/sessions`, {
    method: 'POST',
    headers: authHeaders(ctx.accessToken),
  });
  const body = await res.json() as { data: { id: string; started_at: string; ended_at: string | null } };
  return body.data;
}

describe('sessions routes', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  it('GET /tasks/:taskId/sessions → paginated empty list', async () => {
    const taskId = await createTask(ctx);

    const res = await ctx.app.request(`/tasks/${taskId}/sessions`, {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { success: boolean; data: unknown[]; meta: { total: number } };
    expect(body.success).toBe(true);
    expect(body.data).toEqual([]);
    expect(body.meta.total).toBe(0);
  });

  it('POST /tasks/:taskId/sessions → starts a session', async () => {
    const taskId = await createTask(ctx);

    const res = await ctx.app.request(`/tasks/${taskId}/sessions`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as { success: boolean; data: { id: string; task_id: string; started_at: string; ended_at: null } };
    expect(body.success).toBe(true);
    expect(body.data.task_id).toBe(taskId);
    expect(body.data.started_at).toBeTruthy();
    expect(body.data.ended_at).toBeNull();
  });

  it('POST /sessions/:id/end → ends the session', async () => {
    const taskId = await createTask(ctx);
    const session = await startSession(ctx, taskId);

    const res = await ctx.app.request(`/sessions/${session.id}/end`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { data: { ended_at: string | null } };
    expect(body.data.ended_at).toBeTruthy();
  });

  it('POST /sessions/:id/end on already-ended session → 400', async () => {
    const taskId = await createTask(ctx);
    const session = await startSession(ctx, taskId);

    // End it once
    await ctx.app.request(`/sessions/${session.id}/end`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
    });

    // Try to end it again
    const res = await ctx.app.request(`/sessions/${session.id}/end`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
    });

    expect(res.status).toBe(400);
    const body = await res.json() as { error: string };
    expect(body.error).toMatch(/already ended/i);
  });

  it('GET /sessions/:id → returns single session', async () => {
    const taskId = await createTask(ctx);
    const session = await startSession(ctx, taskId);

    const res = await ctx.app.request(`/sessions/${session.id}`, {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { data: { id: string } };
    expect(body.data.id).toBe(session.id);
  });

  it('GET /sessions/:id with unknown id → 404', async () => {
    const res = await ctx.app.request('/sessions/nonexistent', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    expect(res.status).toBe(404);
  });

  it('GET /tasks/:taskId/sessions for non-existent task → 404', async () => {
    const res = await ctx.app.request('/tasks/nonexistent/sessions', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    expect(res.status).toBe(404);
  });

  it('multiple sessions appear in list ordered by started_at', async () => {
    const taskId = await createTask(ctx);
    const s1 = await startSession(ctx, taskId);
    const s2 = await startSession(ctx, taskId);

    const res = await ctx.app.request(`/tasks/${taskId}/sessions`, {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const body = await res.json() as { data: Array<{ id: string }>; meta: { total: number } };
    expect(body.meta.total).toBe(2);
    expect(body.data[0].id).toBe(s1.id);
    expect(body.data[1].id).toBe(s2.id);
  });
});
