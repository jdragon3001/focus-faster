import { randomUUID } from 'node:crypto';
import { FAKE_USER } from './session';

const USER_ID = FAKE_USER.id;

export function makeGroup(overrides: Partial<Record<string, unknown>> = {}) {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    user_id: USER_ID,
    name: 'Personal',
    color: null,
    is_default: true,
    sort_order: 0,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

export function makeTask(overrides: Partial<Record<string, unknown>> = {}, groupId: string) {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    user_id: USER_ID,
    group_id: groupId,
    title: 'Untitled task',
    description: null,
    ended_at: null,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

export function makeSubstep(taskId: string, overrides: Partial<Record<string, unknown>> = {}) {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    user_id: USER_ID,
    task_id: taskId,
    text: 'Untitled step',
    completed: false,
    completed_at: null,
    sort_order: 1000,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

export function makeLogEntry(taskId: string, overrides: Partial<Record<string, unknown>> = {}) {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    user_id: USER_ID,
    task_id: taskId,
    transcript: 'Untitled log entry',
    cleaned_text: null,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

/** N incomplete tasks with distinct titles, oldest first so `created_at.desc` ordering is deterministic. */
export function generateTasks(count: number, groupId: string, titlePrefix = 'Task') {
  const base = Date.parse('2026-01-01T00:00:00.000Z');
  return Array.from({ length: count }, (_, i) =>
    makeTask(
      {
        title: `${titlePrefix} ${i + 1}`,
        created_at: new Date(base + i * 60_000).toISOString(),
      },
      groupId,
    ),
  );
}
