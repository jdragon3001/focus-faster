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

const pendingOpsCache = new Map<string, { ops: VoiceOp[]; expiresAt: number }>();

function cleanExpiredPending(): void {
  const now = Date.now();
  for (const [key, entry] of pendingOpsCache) {
    if (entry.expiresAt < now) pendingOpsCache.delete(key);
  }
}

export function getPendingOps(commandId: string): VoiceOp[] | null {
  cleanExpiredPending();
  const entry = pendingOpsCache.get(commandId);
  if (!entry) return null;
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
            operations.push({ op: 'log_update', task_id: r.task_id, text: r.text.trim().slice(0, 500), confidence: conf });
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

function opDetail(operation: VoiceOp, snapshot: { groups: GroupSnapshot[] }, focusedGroupId?: string | null): string {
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
      const groupName = snapshot.groups.find((g) => g.id === groupId)?.name ?? 'default';
      return `Create "${operation.title}" in ${groupName}`;
    }
    case 'log_update': return `Log to task`;
    case 'complete_task': return `Mark task complete`;
    case 'quick_complete': return `"${operation.title}" in ${operation.group_name}`;
    case 'create_group': return `Create group "${operation.name}"`;
    case 'ambiguous': return operation.message;
  }
}

export function executeOperations(
  operations: VoiceOp[],
  snapshot: { tasks: TaskSnapshot[]; groups: GroupSnapshot[] },
  focusedGroupId?: string | null,
): Array<{ op: string; detail: string }> {
  const executedOps: Array<{ op: string; detail: string }> = [];

  for (const operation of operations) {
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

        case 'quick_complete': {
          const groupId = resolveGroupId(operation.group_name, snapshot.groups);
          if (!groupId) {
            executedOps.push({ op: 'quick_complete', detail: `No matching group "${operation.group_name}" — skipped` });
            break;
          }

          const now = new Date().toISOString();
          const task = db.createTask(operation.title, groupId, operation.description);
          const session = db.createSession(task.id);
          db.endSession(session.id);

          const logText = operation.description || operation.title;
          const entry = db.createLogEntry(task.id, session.id, logText);
          db.updateLogEntry(entry.id, { cleaned_text: logText });

          db.updateTask(task.id, { status: 'completed', ended_at: now });

          const groupName = snapshot.groups.find((g) => g.id === groupId)?.name ?? operation.group_name;
          executedOps.push({ op: 'quick_complete', detail: `"${operation.title}" in ${groupName}` });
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

  return executedOps;
}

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

  const autoOps = parsed.operations.filter(op => op.op === 'ambiguous' || ('confidence' in op && op.confidence >= CONFIDENCE_THRESHOLD));
  const pendingOps = parsed.operations.filter(op => op.op !== 'ambiguous' && 'confidence' in op && op.confidence < CONFIDENCE_THRESHOLD);

  const executedOps = executeOperations(autoOps, snapshot, focusedGroupId);

  const proposed: ProposedOperation[] = pendingOps.map(op => ({
    op: op.op,
    detail: opDetail(op, snapshot, focusedGroupId),
    confidence: 'confidence' in op ? op.confidence : 1.0,
  }));

  let pendingCommandId: string | null = null;
  if (pendingOps.length > 0) {
    pendingCommandId = commandId;
    pendingOpsCache.set(commandId, { ops: pendingOps, expiresAt: Date.now() + 60_000 });
  }

  return { commandId, transcript, summary: parsed.summary, operations: executedOps, proposed, pendingCommandId };
}
