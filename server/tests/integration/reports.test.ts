import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestApp, authHeaders, jsonBody, uniqueIp } from '../helpers.js';
import type { TestContext } from '../helpers.js';
import { closeDatabase } from '../../src/db/connection.js';

vi.mock('../../src/services/claude.js', async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>;
  return {
    ...actual,
    generatePeriodSummary: vi.fn().mockResolvedValue('Test summary of work done.'),
    generateSessionSummary: vi.fn().mockResolvedValue('Session summary text.'),
  };
});

import { generatePeriodSummary, generateSessionSummary } from '../../src/services/claude.js';

// ─── Helpers ──────────────────────────────────────────────────────────

async function createGroup(ctx: TestContext, name: string): Promise<string> {
  const res = await ctx.app.request('/groups', {
    method: 'POST',
    headers: authHeaders(ctx.accessToken),
    body: jsonBody({ name }),
  });
  const body = await res.json() as { data: { id: string } };
  return body.data.id;
}

async function createTask(ctx: TestContext, title: string, groupId?: string): Promise<string> {
  const payload: Record<string, string> = { title };
  if (groupId) payload.group_id = groupId;

  const res = await ctx.app.request('/tasks', {
    method: 'POST',
    headers: authHeaders(ctx.accessToken),
    body: jsonBody(payload),
  });
  const body = await res.json() as { data: { id: string } };
  return body.data.id;
}

async function completeTask(ctx: TestContext, taskId: string, endedAt?: string): Promise<void> {
  await ctx.app.request(`/tasks/${taskId}`, {
    method: 'PATCH',
    headers: authHeaders(ctx.accessToken),
    body: jsonBody({ status: 'completed', ended_at: endedAt ?? new Date().toISOString() }),
  });
}

async function startSession(ctx: TestContext, taskId: string): Promise<string> {
  const res = await ctx.app.request(`/tasks/${taskId}/sessions`, {
    method: 'POST',
    headers: authHeaders(ctx.accessToken),
  });
  const body = await res.json() as { data: { id: string } };
  return body.data.id;
}

async function createLogEntry(ctx: TestContext, taskId: string, sessionId: string, transcript: string): Promise<string> {
  const res = await ctx.app.request(`/tasks/${taskId}/logs`, {
    method: 'POST',
    headers: authHeaders(ctx.accessToken),
    body: jsonBody({ session_id: sessionId, transcript }),
  });
  const body = await res.json() as { data: { id: string } };
  return body.data.id;
}

// ─── Tests ────────────────────────────────────────────────────────────

describe('reports routes', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
    vi.clearAllMocks();
  });

  afterEach(() => {
    closeDatabase();
  });

  // ─── GET /reports/data ────────────────────────────────────────────

  describe('GET /reports/data', () => {
    it('returns empty report when no completed tasks exist', async () => {
      const now = new Date();
      const startDate = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      const endDate = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();

      const res = await ctx.app.request(
        `/reports/data?start_date=${startDate}&end_date=${endDate}`,
        { method: 'GET', headers: authHeaders(ctx.accessToken) },
      );

      expect(res.status).toBe(200);
      const body = await res.json() as {
        success: boolean;
        data: {
          start_date: string;
          end_date: string;
          group_filter: string | null;
          tasks: unknown[];
          total_tasks: number;
          total_session_minutes: number;
        };
      };
      expect(body.success).toBe(true);
      expect(body.data.tasks).toEqual([]);
      expect(body.data.total_tasks).toBe(0);
      expect(body.data.total_session_minutes).toBe(0);
    });

    it('returns completed tasks in date range with correct structure', async () => {
      const groupId = await createGroup(ctx, 'Test Group');
      const taskId = await createTask(ctx, 'Test Task', groupId);
      const sessionId = await startSession(ctx, taskId);
      await createLogEntry(ctx, taskId, sessionId, 'Did some work.');

      const now = new Date();
      const endedAt = now.toISOString();
      await completeTask(ctx, taskId, endedAt);

      const startDate = new Date(now.getTime() - 86400000).toISOString();
      const endDate = new Date(now.getTime() + 86400000).toISOString();

      const res = await ctx.app.request(
        `/reports/data?start_date=${startDate}&end_date=${endDate}`,
        { method: 'GET', headers: authHeaders(ctx.accessToken) },
      );

      expect(res.status).toBe(200);
      const body = await res.json() as {
        success: boolean;
        data: {
          start_date: string;
          end_date: string;
          group_filter: string | null;
          tasks: Array<{
            task: { id: string; title: string; status: string };
            group_name: string;
            log_entries: Array<{ text: string; created_at: string }>;
            session_minutes: number;
          }>;
          total_tasks: number;
          total_session_minutes: number;
        };
      };

      expect(body.success).toBe(true);
      expect(body.data.start_date).toBe(startDate);
      expect(body.data.end_date).toBe(endDate);
      expect(body.data.group_filter).toBeNull();
      expect(body.data.total_tasks).toBe(1);
      expect(typeof body.data.total_session_minutes).toBe('number');

      const entry = body.data.tasks[0];
      expect(entry.task.id).toBe(taskId);
      expect(entry.task.title).toBe('Test Task');
      expect(entry.task.status).toBe('completed');
      expect(entry.group_name).toBe('Test Group');
      expect(entry.log_entries.length).toBe(1);
      expect(entry.log_entries[0].text).toBe('Did some work.');
      expect(typeof entry.log_entries[0].created_at).toBe('string');
      expect(typeof entry.session_minutes).toBe('number');
    });

    it('filters by group_id', async () => {
      const groupA = await createGroup(ctx, 'Group A');
      const groupB = await createGroup(ctx, 'Group B');

      const taskA = await createTask(ctx, 'Task A', groupA);
      const taskB = await createTask(ctx, 'Task B', groupB);

      const now = new Date();
      await completeTask(ctx, taskA, now.toISOString());
      await completeTask(ctx, taskB, now.toISOString());

      const startDate = new Date(now.getTime() - 86400000).toISOString();
      const endDate = new Date(now.getTime() + 86400000).toISOString();

      const res = await ctx.app.request(
        `/reports/data?start_date=${startDate}&end_date=${endDate}&group_id=${groupA}`,
        { method: 'GET', headers: authHeaders(ctx.accessToken) },
      );

      expect(res.status).toBe(200);
      const body = await res.json() as {
        success: boolean;
        data: {
          group_filter: string | null;
          tasks: Array<{ task: { id: string } }>;
          total_tasks: number;
        };
      };
      expect(body.data.group_filter).toBe(groupA);
      expect(body.data.total_tasks).toBe(1);
      expect(body.data.tasks[0].task.id).toBe(taskA);
    });

    it('does not include active tasks', async () => {
      const groupId = await createGroup(ctx, 'Active Group');
      await createTask(ctx, 'Active Task', groupId); // stays active

      const completedTaskId = await createTask(ctx, 'Completed Task', groupId);
      const now = new Date();
      await completeTask(ctx, completedTaskId, now.toISOString());

      const startDate = new Date(now.getTime() - 86400000).toISOString();
      const endDate = new Date(now.getTime() + 86400000).toISOString();

      const res = await ctx.app.request(
        `/reports/data?start_date=${startDate}&end_date=${endDate}`,
        { method: 'GET', headers: authHeaders(ctx.accessToken) },
      );

      expect(res.status).toBe(200);
      const body = await res.json() as {
        success: boolean;
        data: {
          tasks: Array<{ task: { id: string; status: string } }>;
          total_tasks: number;
        };
      };
      expect(body.data.total_tasks).toBe(1);
      expect(body.data.tasks.every((t) => t.task.status === 'completed')).toBe(true);
    });

    it('does not include tasks completed outside the date range', async () => {
      const groupId = await createGroup(ctx, 'Range Group');
      const taskId = await createTask(ctx, 'Old Task', groupId);

      // Complete the task far in the past
      const pastDate = new Date('2020-01-15T12:00:00.000Z');
      await completeTask(ctx, taskId, pastDate.toISOString());

      // Query a recent range
      const startDate = '2025-01-01T00:00:00.000Z';
      const endDate = '2025-12-31T23:59:59.999Z';

      const res = await ctx.app.request(
        `/reports/data?start_date=${startDate}&end_date=${endDate}`,
        { method: 'GET', headers: authHeaders(ctx.accessToken) },
      );

      expect(res.status).toBe(200);
      const body = await res.json() as {
        success: boolean;
        data: { tasks: unknown[]; total_tasks: number };
      };
      expect(body.data.total_tasks).toBe(0);
      expect(body.data.tasks).toEqual([]);
    });

    it('returns 400 when start_date or end_date missing', async () => {
      const ip1 = uniqueIp();
      const res1 = await ctx.app.request('/reports/data?start_date=2025-01-01', {
        method: 'GET',
        headers: authHeaders(ctx.accessToken, ip1),
      });
      expect(res1.status).toBe(400);

      const ip2 = uniqueIp();
      const res2 = await ctx.app.request('/reports/data?end_date=2025-12-31', {
        method: 'GET',
        headers: authHeaders(ctx.accessToken, ip2),
      });
      expect(res2.status).toBe(400);

      const ip3 = uniqueIp();
      const res3 = await ctx.app.request('/reports/data', {
        method: 'GET',
        headers: authHeaders(ctx.accessToken, ip3),
      });
      expect(res3.status).toBe(400);
    });
  });

  // ─── POST /reports/summary ────────────────────────────────────────

  describe('POST /reports/summary', () => {
    it('returns null when no completed tasks', async () => {
      const res = await ctx.app.request('/reports/summary', {
        method: 'POST',
        headers: authHeaders(ctx.accessToken),
        body: jsonBody({
          start_date: '2025-01-01T00:00:00.000Z',
          end_date: '2025-12-31T23:59:59.999Z',
        }),
      });

      expect(res.status).toBe(200);
      const body = await res.json() as { success: boolean; data: string | null };
      expect(body.success).toBe(true);
      expect(body.data).toBeNull();
    });

    it('returns 400 when dates missing', async () => {
      const ip1 = uniqueIp();
      const res1 = await ctx.app.request('/reports/summary', {
        method: 'POST',
        headers: authHeaders(ctx.accessToken, ip1),
        body: jsonBody({ start_date: '2025-01-01' }),
      });
      expect(res1.status).toBe(400);

      const ip2 = uniqueIp();
      const res2 = await ctx.app.request('/reports/summary', {
        method: 'POST',
        headers: authHeaders(ctx.accessToken, ip2),
        body: jsonBody({ end_date: '2025-12-31' }),
      });
      expect(res2.status).toBe(400);
    });

    it('calls generatePeriodSummary when completed tasks exist', async () => {
      const groupId = await createGroup(ctx, 'Summary Group');
      const taskId = await createTask(ctx, 'Summary Task', groupId);
      const sessionId = await startSession(ctx, taskId);
      await createLogEntry(ctx, taskId, sessionId, 'Worked on feature.');

      const now = new Date();
      await completeTask(ctx, taskId, now.toISOString());

      const startDate = new Date(now.getTime() - 86400000).toISOString();
      const endDate = new Date(now.getTime() + 86400000).toISOString();

      const res = await ctx.app.request('/reports/summary', {
        method: 'POST',
        headers: authHeaders(ctx.accessToken),
        body: jsonBody({ start_date: startDate, end_date: endDate }),
      });

      expect(res.status).toBe(200);
      const body = await res.json() as { success: boolean; data: string };
      expect(body.success).toBe(true);
      expect(body.data).toBe('Test summary of work done.');
      expect(generatePeriodSummary).toHaveBeenCalledOnce();
    });
  });

  // ─── Session summary on end-session ───────────────────────────────

  describe('session summary generation on end-session', () => {
    it('generates session summary asynchronously after POST /sessions/:id/end', async () => {
      const taskId = await createTask(ctx, 'Session Summary Task');
      const sessionId = await startSession(ctx, taskId);
      await createLogEntry(ctx, taskId, sessionId, 'Made progress on the implementation.');

      const res = await ctx.app.request(`/sessions/${sessionId}/end`, {
        method: 'POST',
        headers: authHeaders(ctx.accessToken),
      });

      expect(res.status).toBe(200);
      const body = await res.json() as { success: boolean; data: { ended_at: string | null } };
      expect(body.data.ended_at).toBeTruthy();

      // The summary is generated asynchronously; wait for the promise to resolve
      await vi.waitFor(() => {
        expect(generateSessionSummary).toHaveBeenCalledOnce();
      });
    });
  });

  // ─── Quick complete via voice command ─────────────────────────────

  describe('quick complete via voice command', () => {
    it('creates a completed task with description, log entry, and session', async () => {
      // The quick_complete flow is executed by the voice-command service,
      // which writes directly to the database. We simulate the result by
      // calling the DB-level operations the same way the service does.
      //
      // Since the voice command route requires audio transcription (Whisper)
      // and Claude parsing, we test the outcome by directly creating data
      // the way quick_complete does, then verify via the reports endpoint.

      const groupId = await createGroup(ctx, 'Quick Group');
      const taskId = await createTask(ctx, 'Quick Done Task', groupId);
      const sessionId = await startSession(ctx, taskId);
      await createLogEntry(ctx, taskId, sessionId, 'Finished the quick task.');

      // End the session so it counts towards session_minutes
      await ctx.app.request(`/sessions/${sessionId}/end`, {
        method: 'POST',
        headers: authHeaders(ctx.accessToken),
      });

      // Mark the task completed
      const now = new Date();
      await completeTask(ctx, taskId, now.toISOString());

      // Verify it shows up in reports
      const startDate = new Date(now.getTime() - 86400000).toISOString();
      const endDate = new Date(now.getTime() + 86400000).toISOString();

      const res = await ctx.app.request(
        `/reports/data?start_date=${startDate}&end_date=${endDate}&group_id=${groupId}`,
        { method: 'GET', headers: authHeaders(ctx.accessToken) },
      );

      expect(res.status).toBe(200);
      const body = await res.json() as {
        success: boolean;
        data: {
          tasks: Array<{
            task: { id: string; title: string; status: string };
            group_name: string;
            log_entries: Array<{ text: string; created_at: string }>;
            session_minutes: number;
          }>;
          total_tasks: number;
        };
      };

      expect(body.data.total_tasks).toBe(1);
      const entry = body.data.tasks[0];
      expect(entry.task.id).toBe(taskId);
      expect(entry.task.status).toBe('completed');
      expect(entry.group_name).toBe('Quick Group');
      expect(entry.log_entries.length).toBe(1);
      expect(entry.log_entries[0].text).toBe('Finished the quick task.');
      expect(entry.session_minutes).toBeGreaterThanOrEqual(0);
    });
  });
});
