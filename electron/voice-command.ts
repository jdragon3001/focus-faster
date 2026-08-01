import Anthropic from '@anthropic-ai/sdk';
import { randomUUID } from 'crypto';
import * as db from './db';
import type { Task, Group, LogEntry } from '../src/shared/types';
import { pushChange } from './sync/push';
import { getSyncMode } from './sync/mode';

// ─── Types ──────────────────────────────────────────────────────────

export type VoiceCommandIntent = 'general' | 'create_task' | 'log_update';

export interface VoiceCommandContext {
  transcript: string;
  focusedTaskId?: string | null;
  focusedGroupId?: string | null;
  intent?: VoiceCommandIntent;
}

type VoiceOp =
  | { op: 'create_task'; title: string; group_name?: string; substeps?: string[]; confidence: number }
  | { op: 'log_update'; task_id: string; text: string; confidence: number }
  | { op: 'complete_task'; task_id: string; confidence: number }
  | { op: 'move_task'; task_id: string; group_name: string; confidence: number }
  | { op: 'rename_task'; task_id: string; title: string; confidence: number }
  | { op: 'create_group'; name: string; tasks?: string[]; confidence: number }
  | { op: 'rename_group'; group_name: string; new_name: string; confidence: number }
  | { op: 'delete_group'; group_name: string; confidence: number }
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
  const allTasks = db.getAllTasks(null).filter((t) => !t.ended_at).slice(0, 30);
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

If the transcript doesn't describe any actionable work — it's just a sentence fragment, filler words, trailing thoughts (e.g. "it might be", "I think maybe", "so yeah"), or background noise — use the "ambiguous" op instead of guessing.

IMPORTANT: If the user starts describing something but then RETRACTS it ("never mind", "cancel that", "scratch that", "don't record this", "no actually", "forget it"), they changed their mind. Use "ambiguous" with a message like "Cancelled" — do NOT execute the action they retracted.

Each operation object MUST have an "op" field. Available op values:
- "create_task": Fields: op, title (2-8 words), group_name (optional), substeps (optional string array)
- "log_update": Fields: op, task_id (must be from task list), text (clean past-tense summary)
- "complete_task": Fields: op, task_id (must be from task list)
- "move_task": Fields: op, task_id (must be from task list), group_name (must match existing group)
- "rename_task": Fields: op, task_id (must be from task list), title (new name)
- "create_group": Fields: op, name, tasks (optional string array of task titles)
- "rename_group": Fields: op, group_name (existing group name), new_name (new name)
- "delete_group": Fields: op, group_name (existing group name)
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
  intent?: VoiceCommandIntent,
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

  if (intent === 'create_task') {
    context += '\n\nIMPORTANT: The user clicked the "Create task" button before speaking. They intend to CREATE A NEW TASK. Use create_task unless they explicitly ask for something else (like logging to an existing task). Do NOT log_update to an existing task unless the user clearly references one by name.\nHowever, the title MUST describe actionable work — something you\'d write on a to-do list. If the transcript is just a sentence fragment, filler words, trailing thoughts (e.g. "it might be", "I think maybe", "so yeah"), or doesn\'t describe a specific task, use ambiguous with a message like "Didn\'t catch a task name — try again?"';
  } else if (intent === 'log_update' && focusedTask) {
    const substeps = db.getSubsteps(focusedTask.id);
    const substepList = substeps.length > 0
      ? substeps.map(s => `  - [${s.completed ? 'x' : ' '}] ${s.text}`).join('\n')
      : '  (none)';
    const recentLogs = db.getLogEntries(focusedTask.id).slice(-10);
    const logHistory = recentLogs.length > 0
      ? recentLogs.map(l => `  - ${l.cleaned_text || l.transcript}`).join('\n')
      : '  (none yet)';
    context += `\n\nIMPORTANT: The user clicked the voice log button inside the task "${focusedTask.title}" (id: ${focusedTask.id}).`;
    context += `\nTask sub-steps:\n${substepList}`;
    context += `\nPrevious log entries:\n${logHistory}`;
    context += '\nThey intend to LOG AN UPDATE to this task. You MUST ALWAYS call log_update first to record what the user said. Consider the existing logs above to avoid duplicate entries and to understand what has already been done.';
    context += '\n\nCompletion detection: If the user\'s update also indicates the task is done, call BOTH log_update AND complete_task (in that order — log first, then complete). NEVER call complete_task without also calling log_update. Only add complete_task if ALL aspects of the task are clearly finished — consider the full task title, all incomplete sub-steps, AND the log history. If the update only covers part of the task, do NOT mark it complete.';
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
        case 'move_task':
          if (typeof r.task_id === 'string' && typeof r.group_name === 'string') {
            operations.push({ op: 'move_task', task_id: r.task_id, group_name: r.group_name.trim(), confidence: conf });
          }
          break;
        case 'rename_task':
          if (typeof r.task_id === 'string' && typeof r.title === 'string' && r.title.trim()) {
            operations.push({ op: 'rename_task', task_id: r.task_id, title: r.title.trim().slice(0, 200), confidence: conf });
          }
          break;
        case 'rename_group':
          if (typeof r.group_name === 'string' && typeof r.new_name === 'string' && r.new_name.trim()) {
            operations.push({ op: 'rename_group', group_name: r.group_name.trim(), new_name: r.new_name.trim().slice(0, 100), confidence: conf });
          }
          break;
        case 'delete_group':
          if (typeof r.group_name === 'string' && r.group_name.trim()) {
            operations.push({ op: 'delete_group', group_name: r.group_name.trim(), confidence: conf });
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
    case 'move_task': return `Move task to ${operation.group_name}`;
    case 'rename_task': return `Rename task to "${operation.title}"`;
    case 'quick_complete': return `"${operation.title}" in ${operation.group_name}`;
    case 'create_group': return `Create group "${operation.name}"`;
    case 'rename_group': return `Rename "${operation.group_name}" to "${operation.new_name}"`;
    case 'delete_group': return `Delete group "${operation.group_name}"`;
    case 'ambiguous': return operation.message;
  }
}

function syncPush(table: 'groups' | 'tasks' | 'substeps' | 'log_entries', id: string, op: 'upsert' | 'delete', row?: Record<string, unknown>): void {
  if (getSyncMode() !== 'synced') return;
  pushChange(table, id, op, row).catch((err) => {
    console.error('[sync] pushChange failed:', table, id, err);
  });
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
          syncPush('tasks', task.id, 'upsert', db.getTask(task.id) as unknown as Record<string, unknown>);

          if (operation.substeps) {
            for (const stepText of operation.substeps) {
              const substep = db.createSubstep(task.id, stepText);
              const substepRow = db.getSubsteps(task.id).find(s => s.id === substep.id);
              if (substepRow) syncPush('substeps', substep.id, 'upsert', substepRow as unknown as Record<string, unknown>);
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

          const entry = db.createLogEntry(task.id, operation.text);
          syncPush('log_entries', entry.id, 'upsert', entry as unknown as Record<string, unknown>);

          const updated = db.updateLogEntry(entry.id, { cleaned_text: operation.text });
          if (updated) syncPush('log_entries', entry.id, 'upsert', updated as unknown as Record<string, unknown>);

          executedOps.push({ op: 'log_update', detail: `Logged to "${task.title}"` });
          break;
        }

        case 'complete_task': {
          const task = db.getTask(operation.task_id);
          if (!task) {
            executedOps.push({ op: 'complete_task', detail: 'Task not found — skipped' });
            break;
          }

          db.updateTask(task.id, { ended_at: new Date().toISOString() });
          syncPush('tasks', task.id, 'upsert', db.getTask(task.id) as unknown as Record<string, unknown>);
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
          syncPush('tasks', task.id, 'upsert', db.getTask(task.id) as unknown as Record<string, unknown>);

          const logText = operation.description || operation.title;
          const entry = db.createLogEntry(task.id, logText);
          syncPush('log_entries', entry.id, 'upsert', entry as unknown as Record<string, unknown>);

          const updated = db.updateLogEntry(entry.id, { cleaned_text: logText });
          if (updated) syncPush('log_entries', entry.id, 'upsert', updated as unknown as Record<string, unknown>);

          db.updateTask(task.id, { ended_at: now });
          syncPush('tasks', task.id, 'upsert', db.getTask(task.id) as unknown as Record<string, unknown>);

          const groupName = snapshot.groups.find((g) => g.id === groupId)?.name ?? operation.group_name;
          executedOps.push({ op: 'quick_complete', detail: `"${operation.title}" in ${groupName}` });
          break;
        }

        case 'move_task': {
          const task = db.getTask(operation.task_id);
          if (!task) {
            executedOps.push({ op: 'move_task', detail: 'Task not found — skipped' });
            break;
          }
          const targetGroupId = resolveGroupId(operation.group_name, snapshot.groups);
          if (!targetGroupId) {
            executedOps.push({ op: 'move_task', detail: `No matching group "${operation.group_name}" — skipped` });
            break;
          }
          db.updateTask(task.id, { group_id: targetGroupId });
          syncPush('tasks', task.id, 'upsert', db.getTask(task.id) as unknown as Record<string, unknown>);
          const targetName = snapshot.groups.find((g) => g.id === targetGroupId)?.name ?? operation.group_name;
          executedOps.push({ op: 'move_task', detail: `Moved "${task.title}" to ${targetName}` });
          break;
        }

        case 'rename_task': {
          const task = db.getTask(operation.task_id);
          if (!task) {
            executedOps.push({ op: 'rename_task', detail: 'Task not found — skipped' });
            break;
          }
          db.updateTask(task.id, { title: operation.title });
          syncPush('tasks', task.id, 'upsert', db.getTask(task.id) as unknown as Record<string, unknown>);
          executedOps.push({ op: 'rename_task', detail: `Renamed to "${operation.title}"` });
          break;
        }

        case 'rename_group': {
          const groupId = resolveGroupId(operation.group_name, snapshot.groups);
          if (!groupId) {
            executedOps.push({ op: 'rename_group', detail: `No matching group "${operation.group_name}" — skipped` });
            break;
          }
          db.updateGroup(groupId, { name: operation.new_name });
          const groupRow = db.getAllGroups().find(g => g.id === groupId);
          if (groupRow) syncPush('groups', groupId, 'upsert', groupRow as unknown as Record<string, unknown>);
          executedOps.push({ op: 'rename_group', detail: `Renamed to "${operation.new_name}"` });
          break;
        }

        case 'delete_group': {
          const groupId = resolveGroupId(operation.group_name, snapshot.groups);
          if (!groupId) {
            executedOps.push({ op: 'delete_group', detail: `No matching group "${operation.group_name}" — skipped` });
            break;
          }
          syncPush('groups', groupId, 'delete');
          db.deleteGroup(groupId);
          executedOps.push({ op: 'delete_group', detail: `Deleted "${operation.group_name}"` });
          break;
        }

        case 'create_group': {
          const group = db.createGroup(operation.name);
          const groupRow = db.getAllGroups().find(g => g.id === group.id);
          if (groupRow) syncPush('groups', group.id, 'upsert', groupRow as unknown as Record<string, unknown>);

          if (operation.tasks) {
            for (const taskTitle of operation.tasks) {
              const task = db.createTask(taskTitle, group.id);
              syncPush('tasks', task.id, 'upsert', db.getTask(task.id) as unknown as Record<string, unknown>);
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

import { getToolsByName } from '../supabase/functions/_shared/voice-tools';
import { CLAUDE_MODEL } from './claude';

const TOOLS = getToolsByName([
  'create_task', 'complete_task', 'move_task', 'rename_task',
  'log_update', 'create_group', 'rename_group', 'delete_group',
  'quick_complete', 'ambiguous',
]);

function toolUseToVoiceOps(response: Anthropic.Messages.Message): VoiceOp[] {
  const ops: VoiceOp[] = [];
  for (const block of response.content) {
    if (block.type !== 'tool_use') continue;
    const input = block.input as Record<string, unknown>;
    switch (block.name) {
      case 'create_task': ops.push({ op: 'create_task', title: input.title as string, group_name: input.group_name as string | undefined, substeps: input.substeps as string[] | undefined, confidence: 1.0 }); break;
      case 'complete_task': ops.push({ op: 'complete_task', task_id: input.task_id as string, confidence: 1.0 }); break;
      case 'move_task': ops.push({ op: 'move_task', task_id: input.task_id as string, group_name: input.group_name as string, confidence: 1.0 }); break;
      case 'rename_task': ops.push({ op: 'rename_task', task_id: input.task_id as string, title: input.title as string, confidence: 1.0 }); break;
      case 'log_update': ops.push({ op: 'log_update', task_id: input.task_id as string, text: input.text as string, confidence: 1.0 }); break;
      case 'create_group': ops.push({ op: 'create_group', name: input.name as string, tasks: input.tasks as string[] | undefined, confidence: 1.0 }); break;
      case 'rename_group': ops.push({ op: 'rename_group', group_name: input.group_name as string, new_name: input.new_name as string, confidence: 1.0 }); break;
      case 'delete_group': ops.push({ op: 'delete_group', group_name: input.group_name as string, confidence: 1.0 }); break;
      case 'quick_complete': ops.push({ op: 'quick_complete', title: input.title as string, description: (input.description as string) ?? null, group_name: input.group_name as string, confidence: 1.0 }); break;
      case 'ambiguous': ops.push({ op: 'ambiguous', message: (input.message as string) || 'Could not understand command' }); break;
    }
  }
  return ops;
}

export async function executeVoiceCommand(
  anthropicKey: string,
  context: VoiceCommandContext,
): Promise<CommandExecutionResult> {
  const { transcript, focusedTaskId, focusedGroupId, intent } = context;
  const commandId = randomUUID();
  const snapshot = buildContextSnapshot();

  const userMessage = buildUserMessage(transcript, snapshot, focusedTaskId, focusedGroupId, intent);

  const client = new Anthropic({ apiKey: anthropicKey });
  const response = await client.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 1024,
    tools: TOOLS,
    tool_choice: { type: 'any' },
    system: `You interpret voice commands for a task-tracking app. The user's speech has been transcribed — interpret it generously when the intent is clear. Use the provided tools to execute what the user asked for. You can call multiple tools for multiple requests.

However, do NOT create tasks or log entries from sentence fragments, filler words, or speech that doesn't describe actual work. If the transcript is just trailing thoughts ("it might be", "I think maybe"), background noise transcription, or doesn't contain actionable content, use the ambiguous tool instead.

IMPORTANT: If the user starts describing something but then RETRACTS it within the same transcript ("never mind", "cancel that", "scratch that", "don't record this", "no actually", "forget it"), they changed their mind. Use the ambiguous tool with message "Cancelled" — do NOT execute the action they retracted.`,
    messages: [{ role: 'user', content: userMessage }],
  });

  const operations = toolUseToVoiceOps(response);

  if (operations.length === 0) {
    return { commandId, transcript, summary: 'Could not understand command', operations: [], proposed: [], pendingCommandId: null };
  }

  const executedOps = executeOperations(operations, snapshot, focusedGroupId);

  const summary = executedOps.map((o) => o.detail).join('. ') || 'Done';

  return { commandId, transcript, summary, operations: executedOps, proposed: [], pendingCommandId: null };
}
