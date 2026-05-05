import { randomUUID } from 'node:crypto';
import { getDb } from '../db/connection.js';
import { emitEvent } from '../lib/events.js';
import { transformGroup } from '../lib/transforms.js';
import { logger } from '../lib/logger.js';
import { getClient } from './claude.js';
import type { Task, Group, Session, LogEntry } from '../types.js';

// ─── Types ──────────────────────────────────────────────────────────

export interface VoiceCommandContext {
  userId: string;
  transcript: string;
  commandId: string;
  focusedTaskId?: string | null;
  focusedGroupId?: string | null;
}

type VoiceOp =
  | { op: 'create_task'; title: string; group_name?: string; substeps?: string[]; confidence: number }
  | { op: 'log_update'; task_id: string; text: string; confidence: number }
  | { op: 'complete_task'; task_id: string; confidence: number }
  | { op: 'create_group'; name: string; tasks?: string[]; confidence: number }
  | { op: 'quick_complete'; title: string; description: string | null; group_name: string; confidence: number }
  | { op: 'ambiguous'; message: string };

interface CommandParseResult {
  operations: VoiceOp[];
  summary: string;
}

export interface ProposedOperation {
  op: string;
  detail: string;
  confidence: number;
}

export interface CommandExecutionResult {
  commandId: string;
  transcript: string;
  summary: string;
  operations: Array<{ op: string; detail: string }>;
  proposed: ProposedOperation[];
  pendingCommandId: string | null;
}

const CONFIDENCE_THRESHOLD = 0.95;

const pendingOpsCache = new Map<string, { ops: VoiceOp[]; userId: string; expiresAt: number }>();

function cleanExpiredPending(): void {
  const now = Date.now();
  for (const [key, entry] of pendingOpsCache) {
    if (entry.expiresAt < now) pendingOpsCache.delete(key);
  }
}

export function getPendingOps(commandId: string, userId: string): VoiceOp[] | null {
  cleanExpiredPending();
  const entry = pendingOpsCache.get(commandId);
  if (!entry || entry.userId !== userId) return null;
  pendingOpsCache.delete(commandId);
  return entry.ops;
}

// ─── Context Snapshot ───────────────────────────────────────────────

interface TaskSnapshot {
  id: string;
  title: string;
  group_name: string;
  last_log_at: string | null;
}

interface GroupSnapshot {
  id: string;
  name: string;
  is_default: number;
}

function buildContextSnapshot(userId: string): { tasks: TaskSnapshot[]; groups: GroupSnapshot[] } {
  const db = getDb();

  const groups = db.prepare(
    'SELECT id, name, is_default FROM groups WHERE user_id = ? ORDER BY "order" ASC',
  ).all(userId) as GroupSnapshot[];

  const tasks = db.prepare(`
    SELECT t.id, t.title, g.name as group_name,
      (SELECT MAX(le.created_at) FROM log_entries le WHERE le.task_id = t.id) as last_log_at
    FROM tasks t
    JOIN groups g ON g.id = t.group_id
    WHERE t.user_id = ? AND t.status = 'active'
    ORDER BY t.created_at DESC
    LIMIT 30
  `).all(userId) as TaskSnapshot[];

  return { tasks, groups };
}

// ─── Claude Prompt ──────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are the voice command interpreter for a personal task management app called Focus.

The user spoke a voice command. Parse it into one or more structured operations.

Each operation object MUST have an "op" field. Available op values:
- "create_task": Fields: op, title (2-8 words), group_name (optional), substeps (optional string array)
- "log_update": Fields: op, task_id (must be from task list), text (clean past-tense summary)
- "complete_task": Fields: op, task_id (must be from task list)
- "create_group": Fields: op, name, tasks (optional string array of task titles)
- "quick_complete": Fields: op, title (2-8 word summary), description (1-3 sentence past-tense detail, or null if brief), group_name (MUST match an existing group)
- "ambiguous": Fields: op, message (explain what was unclear)

Rules:
1. Every task_id MUST exist in the provided task list. Never invent IDs.
2. For log_update with no explicit target, prefer the focused task. Otherwise pick the task with the most recent last_log_at.
3. For create_task with no group, omit group_name (server uses default).
4. "Create group X with tasks A, B, C" → one create_group op with tasks array.
5. Match group names case-insensitively to existing groups.
6. If confidence in matching a task is below 60%, use ambiguous instead.
7. For log_update, text should be a clean past-tense summary, not the raw transcript.
8. Use "quick_complete" when the user reports ALREADY FINISHED work that doesn't match any existing active task. Indicators: "I just did/finished/completed X", "just wrapped up X", "done with X for Y". The group_name MUST match an existing group with high confidence — if no group matches, use ambiguous. Never speculatively create groups via quick_complete.
9. If the user gives rich context beyond a short title, capture the extra detail in description. If they only said a short phrase, set description to null.
10. Prefer log_update to an existing active task over quick_complete when the work clearly relates to an active task. quick_complete is for ad-hoc completed work with no matching active task.
11. Format titles in Title Case (capitalize first letter of each word). Format descriptions as proper sentences (capitalize first letter, end with period). Do not just echo the raw transcript — clean it into polished text.
12. For every operation (except "ambiguous"), include a "confidence" field (0.0 to 1.0) indicating how certain you are. 1.0 = completely certain. Use lower values when the transcript is unclear, you are guessing which task or group the user meant, or the action is ambiguous. Most clear commands should be 0.95-1.0. Reserve < 0.95 for genuinely uncertain interpretations.

Return ONLY this JSON shape — no markdown, no code fences, no commentary:
{"operations":[{"op":"create_group","name":"Example","confidence":0.98}],"summary":"Created group Example"}`;


function buildUserMessage(
  transcript: string,
  snapshot: { tasks: TaskSnapshot[]; groups: GroupSnapshot[] },
  focusedTaskId?: string | null,
  focusedGroupId?: string | null,
): string {
  const groupList = snapshot.groups
    .map((g) => `- "${g.name}"${g.is_default ? ' (default)' : ''}`)
    .join('\n');

  const taskList = snapshot.tasks
    .map((t) => `- (id: ${t.id}) "${t.title}" [group: ${t.group_name}]${t.last_log_at ? ` last activity: ${t.last_log_at}` : ''}`)
    .join('\n');

  const focusedTask = focusedTaskId
    ? snapshot.tasks.find((t) => t.id === focusedTaskId)
    : null;

  const focusedGroup = focusedGroupId
    ? snapshot.groups.find((g) => g.id === focusedGroupId)
    : null;

  let context = `Groups:\n${groupList || '(none)'}\n\nActive tasks:\n${taskList || '(none)'}`;

  if (focusedTask || focusedGroup) {
    context += '\n\nUI context (what the user currently has open):';
    if (focusedTask) context += `\n- Focused task: (id: ${focusedTask.id}) "${focusedTask.title}"`;
    if (focusedGroup) context += `\n- Focused group: "${focusedGroup.name}"`;
  }

  context += `\n\nVoice transcript:\n"${transcript}"`;

  return context;
}

// ─── Parse Claude Response ──────────────────────────────────────────

function parseCommandResponse(jsonText: string): CommandParseResult {
  try {
    let cleaned = jsonText.trim();
    // Strip markdown code fences if Claude wrapped the JSON
    if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '');
    }
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const summary = typeof parsed.summary === 'string' ? parsed.summary : 'Command processed';

    if (!Array.isArray(parsed.operations) || parsed.operations.length === 0) {
      return { operations: [{ op: 'ambiguous', message: 'Could not parse the command' }], summary };
    }

    const operations: VoiceOp[] = [];
    for (const raw of parsed.operations) {
      if (typeof raw !== 'object' || raw === null) continue;
      const r = raw as Record<string, unknown>;
      const op = (r.op ?? r.operation ?? r.type ?? r.intent) as string;
      const conf = typeof r.confidence === 'number' ? Math.max(0, Math.min(1, r.confidence)) : 1.0;

      switch (op) {
        case 'create_task':
          if (typeof r.title === 'string' && r.title.trim()) {
            operations.push({
              op: 'create_task',
              title: r.title.trim().slice(0, 200),
              group_name: typeof r.group_name === 'string' ? r.group_name : undefined,
              substeps: Array.isArray(r.substeps)
                ? (r.substeps as unknown[]).filter((s): s is string => typeof s === 'string').slice(0, 5)
                : undefined,
              confidence: conf,
            });
          }
          break;
        case 'log_update':
          if (typeof r.task_id === 'string' && typeof r.text === 'string') {
            operations.push({
              op: 'log_update',
              task_id: r.task_id,
              text: r.text.trim().slice(0, 500),
              confidence: conf,
            });
          }
          break;
        case 'complete_task':
          if (typeof r.task_id === 'string') {
            operations.push({ op: 'complete_task', task_id: r.task_id, confidence: conf });
          }
          break;
        case 'quick_complete':
          if (typeof r.title === 'string' && r.title.trim() && typeof r.group_name === 'string' && r.group_name.trim()) {
            operations.push({
              op: 'quick_complete',
              title: r.title.trim().slice(0, 200),
              description: typeof r.description === 'string' && r.description.trim()
                ? r.description.trim().slice(0, 500)
                : null,
              group_name: r.group_name.trim(),
              confidence: conf,
            });
          }
          break;
        case 'create_group':
          if (typeof r.name === 'string' && r.name.trim()) {
            operations.push({
              op: 'create_group',
              name: r.name.trim().slice(0, 100),
              tasks: Array.isArray(r.tasks)
                ? (r.tasks as unknown[]).filter((s): s is string => typeof s === 'string').slice(0, 10)
                : undefined,
              confidence: conf,
            });
          }
          break;
        case 'ambiguous':
          operations.push({
            op: 'ambiguous',
            message: typeof r.message === 'string' ? r.message : 'Could not understand the command',
          });
          break;
      }
    }

    if (operations.length === 0) {
      return { operations: [{ op: 'ambiguous', message: 'Could not parse the command' }], summary };
    }

    return { operations, summary };
  } catch {
    return {
      operations: [{ op: 'ambiguous', message: 'Failed to process the command' }],
      summary: 'Command processing failed',
    };
  }
}

// ─── Fuzzy Group Matching ───────────────────────────────────────────

function resolveGroupId(
  groupName: string,
  groups: GroupSnapshot[],
): string | null {
  const normalized = groupName.toLowerCase().trim();

  for (const g of groups) {
    if (g.name.toLowerCase().trim() === normalized) return g.id;
  }

  for (const g of groups) {
    if (g.name.toLowerCase().includes(normalized) || normalized.includes(g.name.toLowerCase())) {
      return g.id;
    }
  }

  return null;
}

function getDefaultGroupId(userId: string): string {
  const db = getDb();
  const row = db.prepare(
    'SELECT id FROM groups WHERE user_id = ? AND is_default = 1',
  ).get(userId) as { id: string } | undefined;
  if (!row) throw new Error('No default group found');
  return row.id;
}

// ─── Execute Operations ─────────────────────────────────────────────

export async function executeVoiceCommand(
  context: VoiceCommandContext,
): Promise<CommandExecutionResult> {
  const { userId, transcript, commandId, focusedTaskId, focusedGroupId } = context;
  const snapshot = buildContextSnapshot(userId);

  const userMessage = buildUserMessage(transcript, snapshot, focusedTaskId, focusedGroupId);

  const ai = getClient();
  const response = await ai.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 1024,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: userMessage }],
  });

  const firstBlock = response.content[0];
  const text = firstBlock?.type === 'text' ? firstBlock.text : '';
  logger.info('Voice command Claude response', { userId, transcript, rawResponse: text });
  const parsed = parseCommandResponse(text);
  logger.info('Voice command parsed', { userId, operations: parsed.operations, summary: parsed.summary });

  const autoOps = parsed.operations.filter(op => op.op === 'ambiguous' || ('confidence' in op && op.confidence >= CONFIDENCE_THRESHOLD));
  const lowConfOps = parsed.operations.filter(op => op.op !== 'ambiguous' && 'confidence' in op && op.confidence < CONFIDENCE_THRESHOLD);

  const executedOps: Array<{ op: string; detail: string }> = [];
  const db = getDb();

  for (const operation of autoOps) {
    try {
      switch (operation.op) {
        case 'create_task': {
          let groupId: string;
          if (operation.group_name) {
            groupId = resolveGroupId(operation.group_name, snapshot.groups)
              ?? getDefaultGroupId(userId);
          } else if (focusedGroupId) {
            const validGroup = snapshot.groups.find((g) => g.id === focusedGroupId);
            groupId = validGroup ? focusedGroupId : getDefaultGroupId(userId);
          } else {
            groupId = getDefaultGroupId(userId);
          }

          const taskId = randomUUID();
          const sessionId = randomUUID();
          const now = new Date().toISOString();

          const txn = db.transaction(() => {
            db.prepare(
              'INSERT INTO tasks (id, user_id, group_id, title, description, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            ).run(taskId, userId, groupId, operation.title, null, 'active', now);

            db.prepare(
              'INSERT INTO sessions (id, task_id, started_at, last_heartbeat_at) VALUES (?, ?, ?, ?)',
            ).run(sessionId, taskId, now, now);

            if (operation.substeps) {
              for (let i = 0; i < operation.substeps.length; i++) {
                db.prepare(
                  'INSERT INTO substeps (id, task_id, text, completed, "order", created_at) VALUES (?, ?, ?, ?, ?, ?)',
                ).run(randomUUID(), taskId, operation.substeps[i], 0, (i + 1) * 1000, now);
              }
            }
          });
          txn();

          const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as Task;
          emitEvent(userId, 'task-created', { task });

          const groupName = snapshot.groups.find((g) => g.id === groupId)?.name ?? 'default';
          executedOps.push({ op: 'create_task', detail: `"${operation.title}" in ${groupName}` });
          break;
        }

        case 'log_update': {
          const task = db.prepare(
            'SELECT * FROM tasks WHERE id = ? AND user_id = ?',
          ).get(operation.task_id, userId) as Task | undefined;
          if (!task) {
            executedOps.push({ op: 'log_update', detail: 'Task not found — skipped' });
            break;
          }

          let session = db.prepare(
            'SELECT * FROM sessions WHERE task_id = ? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1',
          ).get(task.id) as Session | undefined;

          if (!session) {
            const sessionId = randomUUID();
            const now = new Date().toISOString();
            db.prepare(
              'INSERT INTO sessions (id, task_id, started_at, last_heartbeat_at) VALUES (?, ?, ?, ?)',
            ).run(sessionId, task.id, now, now);
            session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId) as Session;
            emitEvent(userId, 'session-started', { taskId: task.id, session });
          }

          const entryId = randomUUID();
          const now = new Date().toISOString();
          db.prepare(
            'INSERT INTO log_entries (id, task_id, session_id, transcript, cleaned_text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          ).run(entryId, task.id, session.id, operation.text, operation.text, now);

          const logEntry = db.prepare('SELECT * FROM log_entries WHERE id = ?').get(entryId) as LogEntry;
          emitEvent(userId, 'log-entry-created', { taskId: task.id, entry: logEntry });

          executedOps.push({ op: 'log_update', detail: `Logged to "${task.title}"` });
          break;
        }

        case 'complete_task': {
          const task = db.prepare(
            'SELECT * FROM tasks WHERE id = ? AND user_id = ?',
          ).get(operation.task_id, userId) as Task | undefined;
          if (!task) {
            executedOps.push({ op: 'complete_task', detail: 'Task not found — skipped' });
            break;
          }

          const now = new Date().toISOString();
          db.prepare(
            'UPDATE tasks SET status = ?, ended_at = ? WHERE id = ?',
          ).run('completed', now, task.id);

          const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(task.id) as Task;
          emitEvent(userId, 'task-updated', { task: updated });

          executedOps.push({ op: 'complete_task', detail: `Completed "${task.title}"` });
          break;
        }

        case 'quick_complete': {
          const groupId = resolveGroupId(operation.group_name, snapshot.groups);
          if (!groupId) {
            executedOps.push({ op: 'quick_complete', detail: `No matching group "${operation.group_name}" — skipped` });
            break;
          }

          const taskId = randomUUID();
          const sessionId = randomUUID();
          const entryId = randomUUID();
          const now = new Date().toISOString();
          const logText = operation.description || operation.title;

          const txn = db.transaction(() => {
            db.prepare(
              'INSERT INTO tasks (id, user_id, group_id, title, description, status, created_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            ).run(taskId, userId, groupId, operation.title, operation.description, 'completed', now, now);

            db.prepare(
              'INSERT INTO sessions (id, task_id, started_at, ended_at, last_heartbeat_at) VALUES (?, ?, ?, ?, ?)',
            ).run(sessionId, taskId, now, now, now);

            db.prepare(
              'INSERT INTO log_entries (id, task_id, session_id, transcript, cleaned_text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            ).run(entryId, taskId, sessionId, logText, logText, now);
          });
          txn();

          const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as Task;
          emitEvent(userId, 'task-created', { task });

          const groupName = snapshot.groups.find((g) => g.id === groupId)?.name ?? operation.group_name;
          executedOps.push({ op: 'quick_complete', detail: `"${operation.title}" in ${groupName}` });
          break;
        }

        case 'create_group': {
          const groupId = randomUUID();
          const now = new Date().toISOString();
          const maxOrder = db.prepare(
            'SELECT COALESCE(MAX("order"), 0) as max FROM groups WHERE user_id = ?',
          ).get(userId) as { max: number };

          const txn = db.transaction(() => {
            db.prepare(
              'INSERT INTO groups (id, user_id, name, "order", is_default, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            ).run(groupId, userId, operation.name, maxOrder.max + 1, 0, now);

            if (operation.tasks) {
              for (let i = 0; i < operation.tasks.length; i++) {
                const taskId = randomUUID();
                const sessionId = randomUUID();
                db.prepare(
                  'INSERT INTO tasks (id, user_id, group_id, title, description, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                ).run(taskId, userId, groupId, operation.tasks[i], null, 'active', now);
                db.prepare(
                  'INSERT INTO sessions (id, task_id, started_at, last_heartbeat_at) VALUES (?, ?, ?, ?)',
                ).run(sessionId, taskId, now, now);
              }
            }
          });
          txn();

          const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId) as Group;
          emitEvent(userId, 'group-created', { group: transformGroup(group) });

          if (operation.tasks) {
            const tasks = db.prepare(
              'SELECT * FROM tasks WHERE group_id = ? AND user_id = ?',
            ).all(groupId, userId) as Task[];
            for (const t of tasks) {
              emitEvent(userId, 'task-created', { task: t });
            }
          }

          const taskCount = operation.tasks?.length ?? 0;
          executedOps.push({
            op: 'create_group',
            detail: `"${operation.name}"${taskCount > 0 ? ` with ${taskCount} task${taskCount > 1 ? 's' : ''}` : ''}`,
          });
          break;
        }

        case 'ambiguous': {
          executedOps.push({ op: 'ambiguous', detail: operation.message });
          break;
        }
      }
    } catch (err) {
      logger.error('Voice command operation failed', err, { op: operation.op, userId });
      executedOps.push({ op: operation.op, detail: 'Failed to execute' });
    }
  }

  const proposed: ProposedOperation[] = lowConfOps.map(op => ({
    op: op.op,
    detail: op.op === 'quick_complete' ? `"${op.title}" in ${op.group_name}` :
            op.op === 'create_task' ? `Create "${op.title}"` :
            op.op === 'create_group' ? `Create group "${op.name}"` :
            op.op,
    confidence: 'confidence' in op ? op.confidence : 1.0,
  }));

  let pendingCommandId: string | null = null;
  if (lowConfOps.length > 0) {
    pendingCommandId = commandId;
    pendingOpsCache.set(commandId, { ops: lowConfOps, userId, expiresAt: Date.now() + 60_000 });
  }

  return {
    commandId,
    transcript,
    summary: parsed.summary,
    operations: executedOps,
    proposed,
    pendingCommandId,
  };
}

// Exported for testing
export { parseCommandResponse, buildUserMessage, resolveGroupId, type VoiceOp, type CommandParseResult, type TaskSnapshot, type GroupSnapshot };
