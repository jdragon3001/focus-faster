import Anthropic from '@anthropic-ai/sdk';
import { randomUUID } from 'crypto';
import * as db from './db';
import type { Task, Group, Session, LogEntry } from '../src/shared/types';

// ─── Types ──────────────────────────────────────────────────────────

export interface VoiceCommandContext {
  transcript: string;
  focusedTaskId?: string | null;
  focusedGroupId?: string | null;
}

type VoiceOp =
  | { op: 'create_task'; title: string; group_name?: string; substeps?: string[] }
  | { op: 'log_update'; task_id: string; text: string }
  | { op: 'complete_task'; task_id: string }
  | { op: 'create_group'; name: string; tasks?: string[] }
  | { op: 'ambiguous'; message: string };

interface CommandParseResult {
  operations: VoiceOp[];
  summary: string;
}

export interface CommandExecutionResult {
  commandId: string;
  transcript: string;
  summary: string;
  operations: Array<{ op: string; detail: string }>;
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
  is_default: boolean;
}

function buildContextSnapshot(): { tasks: TaskSnapshot[]; groups: GroupSnapshot[] } {
  const allTasks = db.getAllTasks(null).filter((t) => t.status === 'active').slice(0, 30);
  const allGroups = db.getAllGroups();

  const tasks: TaskSnapshot[] = allTasks.map((t) => {
    const group = allGroups.find((g) => g.id === t.group_id);
    const logs = db.getLogEntries(t.id);
    const lastLog = logs.length > 0 ? logs[logs.length - 1].created_at : null;
    return {
      id: t.id,
      title: t.title,
      group_name: group?.name ?? 'Unknown',
      last_log_at: lastLog,
    };
  });

  const groups: GroupSnapshot[] = allGroups.map((g) => ({
    id: g.id,
    name: g.name,
    is_default: g.is_default,
  }));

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
- "ambiguous": Fields: op, message (explain what was unclear)

Rules:
1. Every task_id MUST exist in the provided task list. Never invent IDs.
2. For log_update with no explicit target, prefer the focused task. Otherwise pick the task with the most recent last_log_at.
3. For create_task with no group, omit group_name (server uses default).
4. "Create group X with tasks A, B, C" → one create_group op with tasks array.
5. Match group names case-insensitively to existing groups.
6. If confidence in matching a task is below 60%, use ambiguous instead.
7. For log_update, text should be a clean past-tense summary, not the raw transcript.

Return ONLY this JSON shape — no markdown, no code fences, no commentary:
{"operations":[{"op":"create_group","name":"Example"}],"summary":"Created group Example"}`;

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

export function parseCommandResponse(jsonText: string): CommandParseResult {
  try {
    let cleaned = jsonText.trim();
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
            });
          }
          break;
        case 'log_update':
          if (typeof r.task_id === 'string' && typeof r.text === 'string') {
            operations.push({ op: 'log_update', task_id: r.task_id, text: r.text.trim().slice(0, 500) });
          }
          break;
        case 'complete_task':
          if (typeof r.task_id === 'string') {
            operations.push({ op: 'complete_task', task_id: r.task_id });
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

function resolveGroupId(groupName: string, groups: GroupSnapshot[]): string | null {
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

function getDefaultGroupId(): string {
  const groups = db.getAllGroups();
  const defaultGroup = groups.find((g) => g.is_default);
  if (!defaultGroup) throw new Error('No default group found');
  return defaultGroup.id;
}

// ─── Execute Operations ─────────────────────────────────────────────

export async function executeVoiceCommand(
  anthropicKey: string,
  context: VoiceCommandContext,
): Promise<CommandExecutionResult> {
  const { transcript, focusedTaskId, focusedGroupId } = context;
  const commandId = randomUUID();
  const snapshot = buildContextSnapshot();

  const userMessage = buildUserMessage(transcript, snapshot, focusedTaskId, focusedGroupId);

  const client = new Anthropic({ apiKey: anthropicKey });
  const response = await client.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 1024,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: userMessage }],
  });

  const text = response.content[0].type === 'text' ? response.content[0].text : '';
  const parsed = parseCommandResponse(text);

  const executedOps: Array<{ op: string; detail: string }> = [];

  for (const operation of parsed.operations) {
    try {
      switch (operation.op) {
        case 'create_task': {
          let groupId: string;
          if (operation.group_name) {
            groupId = resolveGroupId(operation.group_name, snapshot.groups) ?? getDefaultGroupId();
          } else if (focusedGroupId) {
            const validGroup = snapshot.groups.find((g) => g.id === focusedGroupId);
            groupId = validGroup ? focusedGroupId : getDefaultGroupId();
          } else {
            groupId = getDefaultGroupId();
          }

          const task = db.createTask(operation.title, groupId);
          db.createSession(task.id);

          if (operation.substeps) {
            for (const stepText of operation.substeps) {
              db.createSubstep(task.id, stepText);
            }
          }

          const groupName = snapshot.groups.find((g) => g.id === groupId)?.name ?? 'default';
          executedOps.push({ op: 'create_task', detail: `"${operation.title}" in ${groupName}` });
          break;
        }

        case 'log_update': {
          const task = db.getTask(operation.task_id);
          if (!task) {
            executedOps.push({ op: 'log_update', detail: 'Task not found — skipped' });
            break;
          }

          const sessions = db.getSessionsByTask(task.id);
          let session = sessions.find((s) => !s.ended_at);
          if (!session) {
            session = db.createSession(task.id);
          }

          const entry = db.createLogEntry(task.id, session.id, operation.text);
          db.updateLogEntry(entry.id, { cleaned_text: operation.text });

          executedOps.push({ op: 'log_update', detail: `Logged to "${task.title}"` });
          break;
        }

        case 'complete_task': {
          const task = db.getTask(operation.task_id);
          if (!task) {
            executedOps.push({ op: 'complete_task', detail: 'Task not found — skipped' });
            break;
          }

          db.updateTask(task.id, { status: 'completed', ended_at: new Date().toISOString() });
          executedOps.push({ op: 'complete_task', detail: `Completed "${task.title}"` });
          break;
        }

        case 'create_group': {
          const group = db.createGroup(operation.name);

          if (operation.tasks) {
            for (const taskTitle of operation.tasks) {
              const task = db.createTask(taskTitle, group.id);
              db.createSession(task.id);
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
      console.error('[voice-command] Operation failed:', operation.op, err);
      executedOps.push({ op: operation.op, detail: 'Failed to execute' });
    }
  }

  return { commandId, transcript, summary: parsed.summary, operations: executedOps };
}
