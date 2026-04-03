import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createTestApp, authHeaders, jsonBody } from '../helpers.js';
import type { TestContext } from '../helpers.js';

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

async function startSession(ctx: TestContext, taskId: string): Promise<string> {
  const res = await ctx.app.request(`/tasks/${taskId}/sessions`, {
    method: 'POST',
    headers: authHeaders(ctx.accessToken),
  });
  const body = await res.json() as { data: { id: string } };
  return body.data.id;
}

describe('log-entries routes', () => {
  let ctx: TestContext;
  let taskId: string;
  let sessionId: string;

  beforeEach(async () => {
    ctx = await createTestApp();
    taskId = await createTask(ctx);
    sessionId = await startSession(ctx, taskId);
  });

  it('GET /tasks/:taskId/logs → paginated empty list', async () => {
    const res = await ctx.app.request(`/tasks/${taskId}/logs`, {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { success: boolean; data: unknown[]; meta: { total: number } };
    expect(body.success).toBe(true);
    expect(body.data).toEqual([]);
    expect(body.meta.total).toBe(0);
  });

  it('POST /tasks/:taskId/logs → creates manual log entry', async () => {
    const res = await ctx.app.request(`/tasks/${taskId}/logs`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ session_id: sessionId, transcript: 'I worked on the API today.' }),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as { success: boolean; data: { id: string; transcript: string; session_id: string } };
    expect(body.success).toBe(true);
    expect(body.data.transcript).toBe('I worked on the API today.');
    expect(body.data.session_id).toBe(sessionId);
  });

  it('POST /tasks/:taskId/logs without session_id → 400', async () => {
    const res = await ctx.app.request(`/tasks/${taskId}/logs`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ transcript: 'Missing session.' }),
    });
    expect(res.status).toBe(400);
  });

  it('POST /tasks/:taskId/logs without transcript → 400', async () => {
    const res = await ctx.app.request(`/tasks/${taskId}/logs`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ session_id: sessionId }),
    });
    expect(res.status).toBe(400);
  });

  it('POST with session_id from a different task → 404', async () => {
    // Create a second task and its session
    const taskId2 = await createTask(ctx, 'Other task');
    const sessionId2 = await startSession(ctx, taskId2);

    // Try to use sessionId2 for taskId's log
    const res = await ctx.app.request(`/tasks/${taskId}/logs`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ session_id: sessionId2, transcript: 'Cross-task entry' }),
    });
    expect(res.status).toBe(404);
  });

  it('PATCH /logs/:id → updates transcript', async () => {
    const createRes = await ctx.app.request(`/tasks/${taskId}/logs`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ session_id: sessionId, transcript: 'Old text.' }),
    });
    const entry = await createRes.json() as { data: { id: string } };

    const res = await ctx.app.request(`/logs/${entry.data.id}`, {
      method: 'PATCH',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ transcript: 'New text.' }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { data: { transcript: string } };
    expect(body.data.transcript).toBe('New text.');
  });

  it('PATCH /logs/:id also updates cleaned_text', async () => {
    const createRes = await ctx.app.request(`/tasks/${taskId}/logs`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ session_id: sessionId, transcript: 'Raw text.' }),
    });
    const entry = await createRes.json() as { data: { id: string } };

    const res = await ctx.app.request(`/logs/${entry.data.id}`, {
      method: 'PATCH',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ cleaned_text: 'Cleaned version.' }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { data: { cleaned_text: string } };
    expect(body.data.cleaned_text).toBe('Cleaned version.');
  });

  it('DELETE /logs/:id → removes entry', async () => {
    const createRes = await ctx.app.request(`/tasks/${taskId}/logs`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ session_id: sessionId, transcript: 'To be deleted.' }),
    });
    const entry = await createRes.json() as { data: { id: string } };

    const delRes = await ctx.app.request(`/logs/${entry.data.id}`, {
      method: 'DELETE',
      headers: authHeaders(ctx.accessToken),
    });
    expect(delRes.status).toBe(200);

    // Verify gone
    const listRes = await ctx.app.request(`/tasks/${taskId}/logs`, {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const body = await listRes.json() as { data: unknown[] };
    expect(body.data.length).toBe(0);
  });

  it('PATCH /logs/:id with unknown id → 404', async () => {
    const res = await ctx.app.request('/logs/nonexistent', {
      method: 'PATCH',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ transcript: 'x' }),
    });
    expect(res.status).toBe(404);
  });
});
