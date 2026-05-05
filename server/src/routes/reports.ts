import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { getDb } from '../db/connection.js';
import { authMiddleware } from '../middleware/auth.js';
import { generatePeriodSummary } from '../services/claude.js';
import type { AppEnv, Task, LogEntry, Group, ReportData, ReportTaskEntry } from '../types.js';

const reports = new Hono<AppEnv>();
reports.use('*', authMiddleware());

function getCompletedTasksInRange(userId: string, startDate: string, endDate: string, groupId?: string | null): Task[] {
  const db = getDb();
  if (groupId) {
    return db.prepare(`
      SELECT * FROM tasks
      WHERE user_id = ? AND status = 'completed'
        AND ended_at >= ? AND ended_at < ?
        AND group_id = ?
      ORDER BY ended_at DESC
    `).all(userId, startDate, endDate, groupId) as Task[];
  }
  return db.prepare(`
    SELECT * FROM tasks
    WHERE user_id = ? AND status = 'completed'
      AND ended_at >= ? AND ended_at < ?
    ORDER BY ended_at DESC
  `).all(userId, startDate, endDate) as Task[];
}

function getLogEntriesForTasks(startDate: string, endDate: string, taskIds: string[]): LogEntry[] {
  if (taskIds.length === 0) return [];
  const db = getDb();
  const CHUNK_SIZE = 500;
  const results: LogEntry[] = [];
  for (let i = 0; i < taskIds.length; i += CHUNK_SIZE) {
    const chunk = taskIds.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = db.prepare(`
      SELECT * FROM log_entries
      WHERE created_at >= ? AND created_at < ?
        AND task_id IN (${placeholders})
      ORDER BY created_at ASC
    `).all(startDate, endDate, ...chunk) as LogEntry[];
    results.push(...rows);
  }
  return results.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

function getSessionMinutesForTask(taskId: string): number {
  const db = getDb();
  const rows = db.prepare(`
    SELECT started_at, ended_at FROM sessions
    WHERE task_id = ? AND ended_at IS NOT NULL
  `).all(taskId) as { started_at: string; ended_at: string }[];

  let totalMs = 0;
  for (const row of rows) {
    const start = new Date(row.started_at).getTime();
    const end = new Date(row.ended_at).getTime();
    if (end > start) totalMs += end - start;
  }
  return Math.round(totalMs / 60000);
}

// GET /reports/data?start_date=...&end_date=...&group_id=...
reports.get('/data', (c) => {
  const userId = c.get('userId');
  const startDate = c.req.query('start_date');
  const endDate = c.req.query('end_date');
  const groupId = c.req.query('group_id') || null;

  if (!startDate || !endDate) {
    throw new HTTPException(400, { message: 'start_date and end_date are required' });
  }

  const db = getDb();
  const completedTasks = getCompletedTasksInRange(userId, startDate, endDate, groupId);
  const taskIds = completedTasks.map(t => t.id);
  const logEntries = getLogEntriesForTasks(startDate, endDate, taskIds);
  const allGroups = db.prepare(
    'SELECT * FROM groups WHERE user_id = ? ORDER BY "order" ASC',
  ).all(userId) as Group[];

  const taskEntries: ReportTaskEntry[] = completedTasks.map(task => {
    const group = allGroups.find(g => g.id === task.group_id);
    const taskLogs = logEntries
      .filter(l => l.task_id === task.id)
      .map(l => ({ text: l.cleaned_text || l.transcript, created_at: l.created_at }));
    const sessionMinutes = getSessionMinutesForTask(task.id);

    return {
      task,
      group_name: group?.name ?? 'General',
      log_entries: taskLogs,
      session_minutes: sessionMinutes,
    };
  });

  const totalMinutes = taskEntries.reduce((sum, e) => sum + e.session_minutes, 0);

  const report: ReportData = {
    start_date: startDate,
    end_date: endDate,
    group_filter: groupId,
    tasks: taskEntries,
    total_tasks: completedTasks.length,
    total_session_minutes: totalMinutes,
  };

  return c.json({ success: true, data: report });
});

// POST /reports/summary
reports.post('/summary', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json<{ start_date: string; end_date: string; group_id?: string | null }>();

  if (!body.start_date || !body.end_date) {
    throw new HTTPException(400, { message: 'start_date and end_date are required' });
  }

  const db = getDb();
  const completedTasks = getCompletedTasksInRange(userId, body.start_date, body.end_date, body.group_id);
  if (completedTasks.length === 0) {
    return c.json({ success: true, data: null });
  }

  const taskIds = completedTasks.map(t => t.id);
  const logEntries = getLogEntriesForTasks(body.start_date, body.end_date, taskIds);
  const allGroups = db.prepare(
    'SELECT * FROM groups WHERE user_id = ? ORDER BY "order" ASC',
  ).all(userId) as Group[];

  const groupMap = new Map<string, { groupName: string; tasks: Array<{ title: string; description: string | null; logTexts: string[] }> }>();

  for (const task of completedTasks) {
    const group = allGroups.find(g => g.id === task.group_id);
    const groupName = group?.name ?? 'General';
    const groupKey = task.group_id;

    if (!groupMap.has(groupKey)) {
      groupMap.set(groupKey, { groupName, tasks: [] });
    }

    const taskLogs = logEntries
      .filter(l => l.task_id === task.id)
      .map(l => l.cleaned_text || l.transcript);

    groupMap.get(groupKey)!.tasks.push({
      title: task.title,
      description: task.description,
      logTexts: taskLogs,
    });
  }

  const summary = await generatePeriodSummary({
    startDate: body.start_date,
    endDate: body.end_date,
    tasksByGroup: [...groupMap.values()],
  });

  return c.json({ success: true, data: summary });
});

export default reports;
