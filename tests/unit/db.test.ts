import { describe, it, expect, beforeEach } from 'vitest';
import {
  initDatabase,
  createTask,
  getTask,
  getAllTasks,
  updateTask,
  deleteTask,
  searchTasks,
  createSubstep,
  getSubsteps,
  updateSubstep,
  reorderSubstep,
  deleteSubstep,
  createLogEntry,
  updateLogEntry,
  getLogEntries,
  getCompletedTasksInRange,
  getLogEntriesInRange,
} from '../../electron/db';

beforeEach(() => {
  initDatabase(':memory:');
});

// ─── Tasks ─────────────────────────────────────────────────────────

describe('Tasks', () => {
  it('creates a task with correct defaults', () => {
    const task = createTask('Build login page');
    expect(task.id).toBeTruthy();
    expect(task.title).toBe('Build login page');
    expect(task.created_at).toBeTruthy();
    expect(task.ended_at).toBeNull();
  });

  it('retrieves a task by id', () => {
    const created = createTask('Test task');
    const fetched = getTask(created.id);
    expect(fetched).toEqual(created);
  });

  it('returns undefined for nonexistent task', () => {
    expect(getTask('nonexistent')).toBeUndefined();
  });

  it('lists all tasks', () => {
    createTask('First');
    createTask('Second');
    const all = getAllTasks();
    expect(all).toHaveLength(2);
    const titles = all.map(t => t.title);
    expect(titles).toContain('First');
    expect(titles).toContain('Second');
  });

  it('updates task fields', () => {
    const task = createTask('Original');
    const ended = new Date().toISOString();
    const updated = updateTask(task.id, { title: 'Renamed', ended_at: ended });
    expect(updated?.title).toBe('Renamed');
    expect(updated?.ended_at).not.toBeNull();
  });

  it('update with empty fields returns task unchanged', () => {
    const task = createTask('Unchanged');
    const same = updateTask(task.id, {});
    expect(same?.title).toBe('Unchanged');
  });

  it('deletes a task and cascades to substeps and log entries', () => {
    const task = createTask('Doomed');
    createSubstep(task.id, 'Sub 1');
    createLogEntry(task.id, 'Some work');

    deleteTask(task.id);

    expect(getTask(task.id)).toBeUndefined();
    expect(getSubsteps(task.id)).toHaveLength(0);
    expect(getLogEntries(task.id)).toHaveLength(0);
  });

  it('searches tasks by title', () => {
    createTask('Fix login bug');
    createTask('Add dashboard');

    const results = searchTasks('login');
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('Fix login bug');
  });

  it('searches tasks by log entry transcript', () => {
    const task = createTask('Generic task');
    createLogEntry(task.id, 'Worked on authentication flow');

    const results = searchTasks('authentication');
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe(task.id);
  });

  it('search escapes % wildcard', () => {
    createTask('100% done');
    const results = searchTasks('100%');
    expect(results).toHaveLength(1);
  });

  it('search escapes _ wildcard', () => {
    createTask('task_1 cleanup');
    createTask('taskX1 cleanup');
    const results = searchTasks('task_1');
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('task_1 cleanup');
  });
});

// ─── Substeps ──────────────────────────────────────────────────────

describe('Substeps', () => {
  it('creates substep with auto-incrementing order', () => {
    const task = createTask('Task');
    const s1 = createSubstep(task.id, 'Step 1');
    const s2 = createSubstep(task.id, 'Step 2');
    expect(s1.order).toBe(1000);
    expect(s2.order).toBe(2000);
  });

  it('creates substep with explicit order', () => {
    const task = createTask('Task');
    const s = createSubstep(task.id, 'Step', 500);
    expect(s.order).toBe(500);
  });

  it('returns substeps ordered by order ASC', () => {
    const task = createTask('Task');
    createSubstep(task.id, 'Third', 3000);
    createSubstep(task.id, 'First', 1000);
    createSubstep(task.id, 'Second', 2000);

    const steps = getSubsteps(task.id);
    expect(steps.map(s => s.text)).toEqual(['First', 'Second', 'Third']);
  });

  it('updates substep text and completion', () => {
    const task = createTask('Task');
    const sub = createSubstep(task.id, 'Original');

    const updated = updateSubstep(sub.id, {
      text: 'Renamed',
      completed: true,
      completed_at: '2026-01-01T00:00:00Z',
    });

    expect(updated?.text).toBe('Renamed');
    expect(updated?.completed).toBe(true);
    expect(updated?.completed_at).toBe('2026-01-01T00:00:00Z');
  });

  it('maps completed field to boolean', () => {
    const task = createTask('Task');
    const sub = createSubstep(task.id, 'Step');
    expect(sub.completed).toBe(false);

    updateSubstep(sub.id, { completed: true });
    const steps = getSubsteps(task.id);
    expect(steps[0].completed).toBe(true);
  });

  it('reorders a substep', () => {
    const task = createTask('Task');
    const sub = createSubstep(task.id, 'Step', 1000);
    const reordered = reorderSubstep(sub.id, 5000);
    expect(reordered?.order).toBe(5000);
  });

  it('deletes a substep', () => {
    const task = createTask('Task');
    const sub = createSubstep(task.id, 'Doomed');
    deleteSubstep(sub.id);
    expect(getSubsteps(task.id)).toHaveLength(0);
  });
});

// ─── Log Entries ───────────────────────────────────────────────────

describe('Log Entries', () => {
  it('creates a log entry', () => {
    const task = createTask('Task');
    const entry = createLogEntry(task.id, 'I worked on the thing');

    expect(entry.id).toBeTruthy();
    expect(entry.task_id).toBe(task.id);
    expect(entry.transcript).toBe('I worked on the thing');
    expect(entry.cleaned_text).toBeNull();
    expect(entry.created_at).toBeTruthy();
  });

  it('updates cleaned_text on a log entry', () => {
    const task = createTask('Task');
    const entry = createLogEntry(task.id, 'Raw transcript');
    const updated = updateLogEntry(entry.id, { cleaned_text: 'Cleaned version' });
    expect(updated?.cleaned_text).toBe('Cleaned version');
    expect(updated?.transcript).toBe('Raw transcript');
  });

  it('lists log entries by task', () => {
    const task = createTask('Task');
    createLogEntry(task.id, 'First');
    createLogEntry(task.id, 'Second');
    const entries = getLogEntries(task.id);
    expect(entries).toHaveLength(2);
    expect(entries[0].transcript).toBe('First');
    expect(entries[1].transcript).toBe('Second');
  });
});

// ─── Cross-entity integrity ────────────────────────────────────────

describe('Data integrity', () => {
  it('multiple non-ended tasks can coexist', () => {
    createTask('Task A');
    createTask('Task B');
    const active = getAllTasks().filter(t => t.ended_at === null);
    expect(active).toHaveLength(2);
  });

  it('ending a task does not affect other tasks', () => {
    const t1 = createTask('Task A');
    createTask('Task B');
    updateTask(t1.id, { ended_at: new Date().toISOString() });
    const active = getAllTasks().filter(t => t.ended_at === null);
    expect(active).toHaveLength(1);
  });

  it('substep order gap allows insertion between existing steps', () => {
    const task = createTask('Task');
    createSubstep(task.id, 'First', 1000);
    createSubstep(task.id, 'Third', 3000);
    createSubstep(task.id, 'Second', 2000);

    const steps = getSubsteps(task.id);
    expect(steps.map(s => s.text)).toEqual(['First', 'Second', 'Third']);
  });
});

// ─── Task description ──────────────────────────────────────────────

describe('Task description', () => {
  it('creates a task with description', () => {
    const task = createTask('Set up CI', undefined, 'Configured GitHub Actions with test and deploy steps.');
    expect(task.description).toBe('Configured GitHub Actions with test and deploy steps.');
  });

  it('creates a task with null description by default', () => {
    const task = createTask('Simple task');
    expect(task.description).toBeNull();
  });

  it('updates task description', () => {
    const task = createTask('Task');
    const updated = updateTask(task.id, { description: 'Added details' });
    expect(updated?.description).toBe('Added details');
  });

  it('clears task description by setting null', () => {
    const task = createTask('Task', undefined, 'Some description');
    const updated = updateTask(task.id, { description: null });
    expect(updated?.description).toBeNull();
  });
});

// ─── Report queries ─────────────────────────────────────────────────

describe('Report queries', () => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDay = today.toISOString();
  const endOfDay = new Date(today.getTime() + 86400000).toISOString();
  const yesterday = new Date(today.getTime() - 86400000).toISOString();

  it('getCompletedTasksInRange returns completed tasks within range', () => {
    const task = createTask('Done task');
    updateTask(task.id, { ended_at: new Date().toISOString() });

    const results = getCompletedTasksInRange(startOfDay, endOfDay);
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('Done task');
  });

  it('getCompletedTasksInRange excludes non-ended tasks', () => {
    createTask('Active task');

    const results = getCompletedTasksInRange(startOfDay, endOfDay);
    expect(results).toHaveLength(0);
  });

  it('getCompletedTasksInRange excludes tasks outside range', () => {
    const task = createTask('Old task');
    updateTask(task.id, { ended_at: yesterday });

    const results = getCompletedTasksInRange(startOfDay, endOfDay);
    expect(results).toHaveLength(0);
  });

  it('getCompletedTasksInRange filters by group', () => {
    const t1 = createTask('Task in group');
    const t2 = createTask('Task in other group');
    const endedAt = new Date().toISOString();
    updateTask(t1.id, { ended_at: endedAt });
    updateTask(t2.id, { ended_at: endedAt });

    const groupId = t1.group_id!;
    const results = getCompletedTasksInRange(startOfDay, endOfDay, groupId);
    expect(results.length).toBeGreaterThanOrEqual(1);
    results.forEach(t => expect(t.group_id).toBe(groupId));
  });

  it('getLogEntriesInRange returns entries within range', () => {
    const task = createTask('Task');
    createLogEntry(task.id, 'Work done');

    const results = getLogEntriesInRange(startOfDay, endOfDay, [task.id]);
    expect(results).toHaveLength(1);
    expect(results[0].transcript).toBe('Work done');
  });

  it('getLogEntriesInRange filters by task IDs', () => {
    const t1 = createTask('Task 1');
    const t2 = createTask('Task 2');
    createLogEntry(t1.id, 'Log for t1');
    createLogEntry(t2.id, 'Log for t2');

    const results = getLogEntriesInRange(startOfDay, endOfDay, [t1.id]);
    expect(results).toHaveLength(1);
    expect(results[0].transcript).toBe('Log for t1');
  });

  it('getLogEntriesInRange returns all when no taskIds', () => {
    const t1 = createTask('Task 1');
    const t2 = createTask('Task 2');
    createLogEntry(t1.id, 'Log 1');
    createLogEntry(t2.id, 'Log 2');

    const results = getLogEntriesInRange(startOfDay, endOfDay);
    expect(results).toHaveLength(2);
  });
});
