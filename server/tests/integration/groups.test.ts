import { describe, it, expect, beforeEach } from 'vitest';
import { createTestApp, authHeaders, jsonBody } from '../helpers.js';
import type { TestContext } from '../helpers.js';

async function createGroup(ctx: TestContext, name: string, color?: string): Promise<{ id: string; name: string; is_default: boolean }> {
  const body: Record<string, string> = { name };
  if (color) body.color = color;
  const res = await ctx.app.request('/groups', {
    method: 'POST',
    headers: authHeaders(ctx.accessToken),
    body: jsonBody(body),
  });
  const json = await res.json() as { data: { id: string; name: string; is_default: boolean } };
  return json.data;
}

describe('groups routes', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  it('GET /groups → includes default group with is_default: true (boolean)', async () => {
    const res = await ctx.app.request('/groups', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { success: boolean; data: Array<{ name: string; is_default: unknown }> };
    expect(body.success).toBe(true);
    expect(body.data.length).toBeGreaterThanOrEqual(1);

    const defaultGroup = body.data.find((g) => g.is_default);
    expect(defaultGroup).toBeDefined();
    // is_default must be a boolean true, not the integer 1
    expect(defaultGroup!.is_default).toBe(true);
  });

  it('POST /groups → creates a new group', async () => {
    const res = await ctx.app.request('/groups', {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ name: 'Work', color: '#ff0000' }),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as { success: boolean; data: { name: string; color: string; is_default: boolean } };
    expect(body.success).toBe(true);
    expect(body.data.name).toBe('Work');
    expect(body.data.color).toBe('#ff0000');
    expect(body.data.is_default).toBe(false);
  });

  it('POST /groups without name → 400', async () => {
    const res = await ctx.app.request('/groups', {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({}),
    });
    expect(res.status).toBe(400);
  });

  it('POST /groups with whitespace-only name → 400', async () => {
    const res = await ctx.app.request('/groups', {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ name: '   ' }),
    });
    expect(res.status).toBe(400);
  });

  it('PATCH /groups/:id → renames the group', async () => {
    const group = await createGroup(ctx, 'Old Name');

    const res = await ctx.app.request(`/groups/${group.id}`, {
      method: 'PATCH',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ name: 'New Name' }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { data: { name: string } };
    expect(body.data.name).toBe('New Name');
  });

  it('PATCH /groups/:id → updates color', async () => {
    const group = await createGroup(ctx, 'Colorful');

    const res = await ctx.app.request(`/groups/${group.id}`, {
      method: 'PATCH',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ color: '#00ff00' }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as { data: { color: string } };
    expect(body.data.color).toBe('#00ff00');
  });

  it('DELETE /groups/:id → removes group and moves tasks to default', async () => {
    const group = await createGroup(ctx, 'Deletable');

    // Get default group id
    const groupsRes = await ctx.app.request('/groups', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const groupsBody = await groupsRes.json() as { data: Array<{ id: string; is_default: boolean }> };
    const defaultGroup = groupsBody.data.find((g) => g.is_default)!;

    // Create a task in the deletable group
    await ctx.app.request('/tasks', {
      method: 'POST',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ title: 'Orphan Task', group_id: group.id }),
    });

    // Delete the group
    const delRes = await ctx.app.request(`/groups/${group.id}`, {
      method: 'DELETE',
      headers: authHeaders(ctx.accessToken),
    });
    expect(delRes.status).toBe(200);

    // The task should now be in the default group
    const tasksRes = await ctx.app.request(`/tasks?group_id=${defaultGroup.id}`, {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const tasksBody = await tasksRes.json() as { data: Array<{ group_id: string }>; meta: { total: number } };
    expect(tasksBody.data.some((t) => t.group_id === defaultGroup.id)).toBe(true);
  });

  it('DELETE /groups/:id on default group → 400', async () => {
    // Get default group
    const groupsRes = await ctx.app.request('/groups', {
      method: 'GET',
      headers: authHeaders(ctx.accessToken),
    });
    const groupsBody = await groupsRes.json() as { data: Array<{ id: string; is_default: boolean }> };
    const defaultGroup = groupsBody.data.find((g) => g.is_default)!;

    const res = await ctx.app.request(`/groups/${defaultGroup.id}`, {
      method: 'DELETE',
      headers: authHeaders(ctx.accessToken),
    });

    expect(res.status).toBe(400);
    const body = await res.json() as { error: string };
    expect(body.error).toMatch(/cannot delete the default group/i);
  });

  it('PATCH /groups/:id with unknown id → 404', async () => {
    const res = await ctx.app.request('/groups/nonexistent', {
      method: 'PATCH',
      headers: authHeaders(ctx.accessToken),
      body: jsonBody({ name: 'Ghost' }),
    });
    expect(res.status).toBe(404);
  });
});
