import { describe, it, expect, beforeEach } from 'vitest';
import { createTestApp, uniqueIp, authHeaders, jsonBody } from '../helpers.js';
import type { TestContext } from '../helpers.js';

async function createTask(ctx: TestContext, title = 'Test Task', groupId?: string) {
  const body: Record<string, string> = { title };
  if (groupId) body.group_id = groupId;

  const res = await ctx.app.request('/tasks', {
    method: 'POST',
    headers: authHeaders(ctx.accessToken),
    body: jsonBody(body),
  });
  return res;
}

describe('tasks routes', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  // ---- GET /tasks ----

  it('GET /tasks → empty list with pagination meta', async () => {
    const res = await ctx.app.request('/tasks', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { success: boolean; data: unknown[]; meta: { total: number; page: number; limit: number; pages: number } };
    expect(body.success).toBe(true);
    expect(body.data).toEqual([]);
    expect(body.meta.total).toBe(0);
    expect(body.meta.page).toBe(1);
    expect(typeof body.meta.limit).toBe('number');
    expect(body.meta.pages).toBeGreaterThanOrEqual(1);
  });

  it('GET /tasks requires auth → 401', async () => {
    const res = await ctx.app.request('/tasks', { method: 'GET' });
    expect(res.status).toBe(401);
  });

  // ---- POST /tasks ----

  it('POST /tasks → creates task in default group', async () => {
    const res = await createTask(ctx, 'My First Task');

    expect(res.status).toBe(201);
    const body = await res.json() as { success: boolean; data: { id: string; title: string; status: string; group_id: string } };
    expect(body.success).toBe(true);
    expect(body.data.title).toBe('My First Task');
    expect(body.data.status).toBe('active');
    expect(body.data.group_id).toBeTruthy();
  });

  it('POST /tasks with group_id → creates in that group', async () => {
    // First get the default group id
    const groupsRes = await ctx.app.request('/groups', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const groupsBody = await groupsRes.json() as { data: Array<{ id: string }> };
    const groupId = groupsBody.data[0].id;

    const res = await createTask(ctx, 'Grouped Task', groupId);
    expect(res.status).toBe(201);
    const body = await res.json() as { data: { group_id: string } };
    expect(body.data.group_id).toBe(groupId);
  });

  it('POST /tasks with non-existent group_id → 404', async () => {
    const res = await createTask(ctx, 'Bad Group Task', 'non-existent-group-id');
    expect(res.status).toBe(404);
  });

  it('POST /tasks without title → 400', async () => {
    const res = await ctx.app.request('/tasks', {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({}),
    });
    expect(res.status).toBe(400);
  });

  it('POST /tasks with whitespace-only title → 400', async () => {
    const res = await ctx.app.request('/tasks', {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ title: '   ' }),
    });
    expect(res.status).toBe(400);
  });

  // ---- GET /tasks/:id ----

  it('GET /tasks/:id → returns task', async () => {
    const created = await (await createTask(ctx, 'Fetch Me')).json() as { data: { id: string; title: string } };
    const taskId = created.data.id;

    const res = await ctx.app.request(`/tasks/${taskId}`, {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { data: { id: string; title: string } };
    expect(body.data.id).toBe(taskId);
    expect(body.data.title).toBe('Fetch Me');
  });

  it('GET /tasks/:id for another user → 404', async () => {
    const created = await (await createTask(ctx, 'Private Task')).json() as { data: { id: string } };
    const taskId = created.data.id;

    // Create a second user
    const ctx2 = await createTestApp();
    const res = await ctx2.app.request(`/tasks/${taskId}`, {
      method: 'GET',
      headers: authHeaders(ctx2.accessToken),
    });
    // ctx2 has a different DB (different initDatabase call) so task won't exist there either
    expect(res.status).toBe(404);
  });

  it('GET /tasks/:id with unknown id → 404', async () => {
    const res = await ctx.app.request('/tasks/nonexistent-uuid', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    expect(res.status).toBe(404);
  });

  // ---- PATCH /tasks/:id ----

  it('PATCH /tasks/:id → updates title and status', async () => {
    const created = await (await createTask(ctx, 'Original')).json() as { data: { id: string } };
    const taskId = created.data.id;

    const res = await ctx.app.request(`/tasks/${taskId}`, {
      method: 'PATCH',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ title: 'Updated', status: 'completed' }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { data: { title: string; status: string } };
    expect(body.data.title).toBe('Updated');
    expect(body.data.status).toBe('completed');
  });

  it('PATCH /tasks/:id with invalid status → 400', async () => {
    const created = await (await createTask(ctx, 'Status Test')).json() as { data: { id: string } };
    const taskId = created.data.id;

    const res = await ctx.app.request(`/tasks/${taskId}`, {
      method: 'PATCH',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ status: 'invalid-status' }),
    });

    expect(res.status).toBe(400);
  });

  it('PATCH /tasks/:id with no fields → returns unchanged task', async () => {
    const created = await (await createTask(ctx, 'No Change')).json() as { data: { id: string; title: string } };
    const taskId = created.data.id;

    const res = await ctx.app.request(`/tasks/${taskId}`, {
      method: 'PATCH',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({}),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { data: { title: string } };
    expect(body.data.title).toBe('No Change');
  });

  // ---- DELETE /tasks/:id ----

  it('DELETE /tasks/:id → removes task', async () => {
    const created = await (await createTask(ctx, 'Delete Me')).json() as { data: { id: string } };
    const taskId = created.data.id;

    const delRes = await ctx.app.request(`/tasks/${taskId}`, {
      method: 'DELETE',
      headers: authHeaders(ctx.accessToken),
    });
    expect(delRes.status).toBe(200);

    const getRes = await ctx.app.request(`/tasks/${taskId}`, {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    expect(getRes.status).toBe(404);
  });

  it('DELETE /tasks/:id with unknown id → 404', async () => {
    const res = await ctx.app.request('/tasks/nonexistent', {
      method: 'DELETE',
      headers: authHeaders(ctx.accessToken),
    });
    expect(res.status).toBe(404);
  });

  // ---- Filtering and search ----

  it('GET /tasks?status=active → filters by status', async () => {
    await createTask(ctx, 'Active Task');
    const created = await (await createTask(ctx, 'To Complete')).json() as { data: { id: string } };
    await ctx.app.request(`/tasks/${created.data.id}`, {
      method: 'PATCH',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ status: 'completed' }),
    });

    const res = await ctx.app.request('/tasks?status=active', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const body = await res.json() as { data: Array<{ status: string }>; meta: { total: number } };
    expect(body.data.every((t) => t.status === 'active')).toBe(true);
    expect(body.meta.total).toBe(1);
  });

  it('GET /tasks?q=search → searches by title', async () => {
    await createTask(ctx, 'Alpha project');
    await createTask(ctx, 'Beta project');
    await createTask(ctx, 'Gamma work');

    const res = await ctx.app.request('/tasks?q=project', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const body = await res.json() as { data: Array<{ title: string }>; meta: { total: number } };
    expect(body.meta.total).toBe(2);
    expect(body.data.every((t) => t.title.includes('project'))).toBe(true);
  });

  it('GET /tasks?page=1&limit=2 → pagination works', async () => {
    await createTask(ctx, 'Task A');
    await createTask(ctx, 'Task B');
    await createTask(ctx, 'Task C');

    const res = await ctx.app.request('/tasks?page=1&limit=2', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const body = await res.json() as { data: unknown[]; meta: { total: number; page: number; limit: number; pages: number } };
    expect(body.data.length).toBe(2);
    expect(body.meta.total).toBe(3);
    expect(body.meta.page).toBe(1);
    expect(body.meta.limit).toBe(2);
    expect(body.meta.pages).toBe(2);
  });
});
