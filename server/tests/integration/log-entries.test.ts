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

  // ─── /logs/:id/move ──────────────────────────────────────────────

  async function createLog(taskIdArg: string, sessionIdArg: string, text = 'entry'): Promise<string> {
    const res = await ctx.app.request(`/tasks/${taskIdArg}/logs`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ session_id: sessionIdArg, transcript: text }),
    });
    const body = await res.json() as { data: { id: string } };
    return body.data.id;
  }

  it('POST /logs/:id/move → moves entry to another active task with a fresh session', async () => {
    const entryId = await createLog(taskId, sessionId);
    const targetTaskId = await createTask(ctx, 'Target task');

    const res = await ctx.app.request(`/logs/${entryId}/move`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ target_task_id: targetTaskId }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { success: boolean; data: { task_id: string; session_id: string } };
    expect(body.success).toBe(true);
    expect(body.data.task_id).toBe(targetTaskId);
    // New session was created on the target
    expect(body.data.session_id).not.toBe(sessionId);

    // Source task no longer has the entry
    const sourceList = await ctx.app.request(`/tasks/${taskId}/logs`, {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const sourceBody = await sourceList.json() as { data: { id: string }[] };
    expect(sourceBody.data.find((e) => e.id === entryId)).toBeUndefined();

    // Target task has it
    const targetList = await ctx.app.request(`/tasks/${targetTaskId}/logs`, {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const targetBody = await targetList.json() as { data: { id: string }[] };
    expect(targetBody.data.find((e) => e.id === entryId)).toBeDefined();
  });

  it('POST /logs/:id/move → 400 when moving onto a completed task', async () => {
    const entryId = await createLog(taskId, sessionId);
    const targetTaskId = await createTask(ctx, 'Done already');
    // Mark target as completed
    await ctx.app.request(`/tasks/${targetTaskId}`, {
      method: 'PATCH',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ status: 'completed', ended_at: new Date().toISOString() }),
    });

    const res = await ctx.app.request(`/logs/${entryId}/move`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ target_task_id: targetTaskId }),
    });

    expect(res.status).toBe(400);

    // Entry must not have moved
    const sourceList = await ctx.app.request(`/tasks/${taskId}/logs`, {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const sourceBody = await sourceList.json() as { data: { id: string }[] };
    expect(sourceBody.data.find((e) => e.id === entryId)).toBeDefined();
  });

  it('POST /logs/:id/move → 404 when target task belongs to a different user', async () => {
    const entryId = await createLog(taskId, sessionId);
    const otherCtx = await createTestApp();
    const otherTaskId = await createTask(otherCtx, 'Foreign task');

    const res = await ctx.app.request(`/logs/${entryId}/move`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ target_task_id: otherTaskId }),
    });

    expect(res.status).toBe(404);
  });

  it('POST /logs/:id/move → 404 when log entry belongs to a different user', async () => {
    const entryId = await createLog(taskId, sessionId);
    const otherCtx = await createTestApp();
    const otherTaskId = await createTask(otherCtx, 'Their task');

    const res = await otherCtx.app.request(`/logs/${entryId}/move`, {
      method: 'POST',
      headers: authHeaders(otherCtx.accessToken),
      body: jsonBody({ target_task_id: otherTaskId }),
    });

    expect(res.status).toBe(404);
  });

  it('POST /logs/:id/move → 400 without target_task_id', async () => {
    const entryId = await createLog(taskId, sessionId);
    const res = await ctx.app.request(`/logs/${entryId}/move`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({}),
    });
    expect(res.status).toBe(400);
  });
});
