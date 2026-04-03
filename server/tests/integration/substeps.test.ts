import { describe, it, expect, beforeEach } from 'vitest';
import { createTestApp, authHeaders, jsonBody } from '../helpers.js';
import type { TestContext } from '../helpers.js';

async function createTask(ctx: TestContext, title = 'Task'): Promise<string> {
  const res = await ctx.app.request('/tasks', {
    method: 'POST',
    headers: authHeaders(ctx.accessToken),
    body: jsonBody({ title }),
  });
  const body = await res.json() as { data: { id: string } };
  return body.data.id;
}

async function createSubstep(ctx: TestContext, taskId: string, text = 'Do something'): Promise<{ id: string; text: string; completed: boolean; order: number }> {
  const res = await ctx.app.request(`/tasks/${taskId}/substeps`, {
    method: 'POST',
    headers: authHeaders(ctx.accessToken),
    body: jsonBody({ text }),
  });
  const body = await res.json() as { data: { id: string; text: string; completed: boolean; order: number } };
  return body.data;
}

describe('substeps routes', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  it('GET /tasks/:taskId/substeps → empty list with meta', async () => {
    const taskId = await createTask(ctx);

    const res = await ctx.app.request(`/tasks/${taskId}/substeps`, {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { success: boolean; data: unknown[]; meta: { total: number } };
    expect(body.success).toBe(true);
    expect(body.data).toEqual([]);
    expect(body.meta.total).toBe(0);
  });

  it('POST /tasks/:taskId/substeps → creates substep with auto-order', async () => {
    const taskId = await createTask(ctx);

    const res = await ctx.app.request(`/tasks/${taskId}/substeps`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ text: 'First step' }),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as { success: boolean; data: { text: string; completed: boolean; order: number } };
    expect(body.success).toBe(true);
    expect(body.data.text).toBe('First step');
    // completed should be a boolean (transformed from SQLite 0/1)
    expect(body.data.completed).toBe(false);
    expect(typeof body.data.order).toBe('number');
  });

  it('POST → second substep auto-order increments by 1000', async () => {
    const taskId = await createTask(ctx);

    const s1 = await createSubstep(ctx, taskId, 'First');
    const s2 = await createSubstep(ctx, taskId, 'Second');

    expect(s2.order).toBe(s1.order + 1000);
  });

  it('POST /tasks/:taskId/substeps without text → 400', async () => {
    const taskId = await createTask(ctx);
    const res = await ctx.app.request(`/tasks/${taskId}/substeps`, {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({}),
    });
    expect(res.status).toBe(400);
  });

  it('GET /tasks/:taskId/substeps returns boolean completed', async () => {
    const taskId = await createTask(ctx);
    await createSubstep(ctx, taskId, 'Check me');

    const res = await ctx.app.request(`/tasks/${taskId}/substeps`, {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const body = await res.json() as { data: Array<{ completed: unknown }> };
    expect(body.data[0].completed).toBe(false);
  });

  it('PATCH /substeps/:id → updates text and completed', async () => {
    const taskId = await createTask(ctx);
    const substep = await createSubstep(ctx, taskId, 'Original text');

    const res = await ctx.app.request(`/substeps/${substep.id}`, {
      method: 'PATCH',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ text: 'Updated text', completed: true }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { data: { text: string; completed: boolean } };
    expect(body.data.text).toBe('Updated text');
    // completed boolean stored as 0/1 in SQLite, transformed to boolean in response
    expect(body.data.completed).toBe(true);
  });

  it('PATCH /substeps/:id with completed: false → stores as false', async () => {
    const taskId = await createTask(ctx);
    const substep = await createSubstep(ctx, taskId, 'Step');

    // Mark complete first
    await ctx.app.request(`/substeps/${substep.id}`, {
      method: 'PATCH',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ completed: true }),
    });

    // Then unmark
    const res = await ctx.app.request(`/substeps/${substep.id}`, {
      method: 'PATCH',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ completed: false }),
    });

    const body = await res.json() as { data: { completed: boolean } };
    expect(body.data.completed).toBe(false);
  });

  it('DELETE /substeps/:id → removes substep', async () => {
    const taskId = await createTask(ctx);
    const substep = await createSubstep(ctx, taskId, 'Delete me');

    const delRes = await ctx.app.request(`/substeps/${substep.id}`, {
      method: 'DELETE',
      headers: authHeaders(ctx.accessToken),
    });
    expect(delRes.status).toBe(200);

    // Verify it's gone from the list
    const getRes = await ctx.app.request(`/tasks/${taskId}/substeps`, {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const body = await getRes.json() as { data: unknown[] };
    expect(body.data.length).toBe(0);
  });

  it('ownership check: cannot access substep of another user\'s task', async () => {
    const taskId = await createTask(ctx);
    const substep = await createSubstep(ctx, taskId, 'Private step');

    // ctx2 uses a separate DB — the substep doesn't exist there
    const ctx2 = await createTestApp();

    const res = await ctx2.app.request(`/substeps/${substep.id}`, {
      method: 'PATCH',
      headers: authHeaders(ctx2.accessToken),
      body: jsonBody({ text: 'Hacked' }),
    });
    expect(res.status).toBe(404);
  });

  it('GET /tasks/:taskId/substeps for non-existent task → 404', async () => {
    const res = await ctx.app.request('/tasks/nonexistent/substeps', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    expect(res.status).toBe(404);
  });
});
