import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { randomUUID } from 'node:crypto';
import { authMiddleware } from '../middleware/auth.js';
import { transcribeAudio } from '../services/whisper.js';
import { executeVoiceCommand, getPendingOps } from '../services/voice-command.js';
import { getDb } from '../db/connection.js';
import type { Task, Group, Session, LogEntry } from '../types.js';
import { emitEvent } from '../lib/events.js';
import { logger } from '../lib/logger.js';
import type { AppEnv } from '../types.js';

const voiceCommand = new Hono<AppEnv>();
voiceCommand.use('*', authMiddleware());

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_AUDIO_TYPES = ['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav'];

function validateAudioFile(file: unknown): asserts file is File {
  if (!(file instanceof File)) {
    throw new HTTPException(400, { message: 'No audio file provided' });
  }
  if (file.size > MAX_FILE_SIZE) {
    throw new HTTPException(400, { message: 'Audio file too large (max 10MB)' });
  }
  if (file.type && !ALLOWED_AUDIO_TYPES.some((t) => file.type.startsWith(t))) {
    throw new HTTPException(400, { message: `Unsupported audio format: ${file.type}` });
  }
}

voiceCommand.post('/command', async (c) => {
  const userId = c.get('userId');

  const body = await c.req.parseBody();
  const file = body['audio'];
  const focusedTaskId = body['current_task_id'] as string | undefined;
  const focusedGroupId = body['current_group_id'] as string | undefined;

  validateAudioFile(file);

  const audioBuffer = Buffer.from(await file.arrayBuffer());
  let transcript: string;
  try {
    transcript = await transcribeAudio(audioBuffer, file.type);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Transcription failed';
    throw new HTTPException(422, { message });
  }

  const commandId = randomUUID();

  executeVoiceCommand(
    { userId, transcript, commandId, focusedTaskId, focusedGroupId },
  ).then((result) => {
    const onlyAmbiguous = result.operations.length === 1 && result.operations[0].op === 'ambiguous';
    if (onlyAmbiguous) {
      emitEvent(userId, 'voice-command-error', {
        commandId,
        transcript,
        reason: 'ambiguous',
        message: result.operations[0].detail,
      });
    } else {
      emitEvent(userId, 'voice-command-result', {
        commandId,
        transcript,
        summary: result.summary,
        operations: result.operations,
        proposed: result.proposed,
        pendingCommandId: result.pendingCommandId,
      });
    }
  }).catch((err) => {
    logger.error('Voice command execution failed', err, { userId, commandId });
    emitEvent(userId, 'voice-command-error', {
      commandId,
      transcript,
      reason: 'error',
      message: 'Voice command failed — please try again',
    });
  });

  return c.json({
    success: true,
    data: { commandId, transcript },
  });
});

voiceCommand.post('/command/:commandId/confirm', async (c) => {
  const userId = c.get('userId');
  const commandId = c.req.param('commandId');
  const body = await c.req.json<{ approvedIndices: number[] }>();

  if (!Array.isArray(body.approvedIndices)) {
    throw new HTTPException(400, { message: 'approvedIndices is required' });
  }

  const pendingOps = getPendingOps(commandId, userId);
  if (!pendingOps) {
    throw new HTTPException(410, { message: 'Command expired or not found' });
  }

  const approved = body.approvedIndices
    .filter(i => i >= 0 && i < pendingOps.length)
    .map(i => pendingOps[i]);

  if (approved.length === 0) {
    return c.json({ success: true, data: { operations: [], summary: 'No operations confirmed.' } });
  }

  const db = getDb();
  const executedOps: Array<{ op: string; detail: string }> = [];
  const groups = db.prepare('SELECT id, name, is_default FROM groups WHERE user_id = ?').all(userId) as Array<{ id: string; name: string; is_default: number }>;

  for (const operation of approved) {
    try {
      switch (operation.op) {
        case 'create_task': {
          let groupId: string;
          if (operation.group_name) {
            const normalized = operation.group_name.toLowerCase().trim();
            const match = groups.find(g => g.name.toLowerCase().trim() === normalized) ?? groups.find(g => g.name.toLowerCase().includes(normalized));
            groupId = match?.id ?? groups.find(g => g.is_default)!.id;
          } else {
            groupId = groups.find(g => g.is_default)!.id;
          }
          const taskId = randomUUID();
          const now = new Date().toISOString();
          db.prepare('INSERT INTO tasks (id, user_id, group_id, title, description, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(taskId, userId, groupId, operation.title, null, 'active', now);
          db.prepare('INSERT INTO sessions (id, task_id, started_at, last_heartbeat_at) VALUES (?, ?, ?, ?)').run(randomUUID(), taskId, now, now);
          const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as Task;
          emitEvent(userId, 'task-created', { task });
          const groupName = groups.find(g => g.id === groupId)?.name ?? 'default';
          executedOps.push({ op: 'create_task', detail: `"${operation.title}" in ${groupName}` });
          break;
        }
        case 'quick_complete': {
          const normalized = operation.group_name.toLowerCase().trim();
          const match = groups.find(g => g.name.toLowerCase().trim() === normalized) ?? groups.find(g => g.name.toLowerCase().includes(normalized));
          if (!match) {
            executedOps.push({ op: 'quick_complete', detail: `No matching group "${operation.group_name}"` });
            break;
          }
          const taskId = randomUUID();
          const sessionId = randomUUID();
          const now = new Date().toISOString();
          const logText = operation.description || operation.title;
          const txn = db.transaction(() => {
            db.prepare('INSERT INTO tasks (id, user_id, group_id, title, description, status, created_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(taskId, userId, match.id, operation.title, operation.description, 'completed', now, now);
            db.prepare('INSERT INTO sessions (id, task_id, started_at, ended_at, last_heartbeat_at) VALUES (?, ?, ?, ?, ?)').run(sessionId, taskId, now, now, now);
            db.prepare('INSERT INTO log_entries (id, task_id, session_id, transcript, cleaned_text, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(), taskId, sessionId, logText, logText, now);
          });
          txn();
          const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as Task;
          emitEvent(userId, 'task-created', { task });
          executedOps.push({ op: 'quick_complete', detail: `"${operation.title}" in ${match.name}` });
          break;
        }
        case 'log_update': {
          const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(operation.task_id, userId) as Task | undefined;
          if (!task) { executedOps.push({ op: 'log_update', detail: 'Task not found' }); break; }
          let session = db.prepare('SELECT * FROM sessions WHERE task_id = ? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1').get(task.id) as Session | undefined;
          if (!session) {
            const sid = randomUUID();
            const now = new Date().toISOString();
            db.prepare('INSERT INTO sessions (id, task_id, started_at, last_heartbeat_at) VALUES (?, ?, ?, ?)').run(sid, task.id, now, now);
            session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sid) as Session;
          }
          const eid = randomUUID();
          db.prepare('INSERT INTO log_entries (id, task_id, session_id, transcript, cleaned_text, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(eid, task.id, session.id, operation.text, operation.text, new Date().toISOString());
          const entry = db.prepare('SELECT * FROM log_entries WHERE id = ?').get(eid) as LogEntry;
          emitEvent(userId, 'log-entry-created', { taskId: task.id, entry });
          executedOps.push({ op: 'log_update', detail: `Logged to "${task.title}"` });
          break;
        }
        case 'complete_task': {
          const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(operation.task_id, userId) as Task | undefined;
          if (!task) { executedOps.push({ op: 'complete_task', detail: 'Task not found' }); break; }
          db.prepare('UPDATE tasks SET status = ?, ended_at = ? WHERE id = ?').run('completed', new Date().toISOString(), task.id);
          const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(task.id) as Task;
          emitEvent(userId, 'task-updated', { task: updated });
          executedOps.push({ op: 'complete_task', detail: `Completed "${task.title}"` });
          break;
        }
        case 'create_group': {
          const gid = randomUUID();
          const now = new Date().toISOString();
          const maxOrder = db.prepare('SELECT COALESCE(MAX("order"), 0) as max FROM groups WHERE user_id = ?').get(userId) as { max: number };
          db.prepare('INSERT INTO groups (id, user_id, name, "order", is_default, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(gid, userId, operation.name, maxOrder.max + 1, 0, now);
          executedOps.push({ op: 'create_group', detail: `Created group "${operation.name}"` });
          break;
        }
        default:
          break;
      }
    } catch (err) {
      logger.error('Confirm op failed', err, { op: operation.op, userId });
      executedOps.push({ op: operation.op, detail: 'Failed to execute' });
    }
  }

  emitEvent(userId, 'voice-command-result', {
    commandId,
    summary: `Confirmed ${executedOps.length} action${executedOps.length !== 1 ? 's' : ''}.`,
    operations: executedOps,
    proposed: [],
    pendingCommandId: null,
  });

  return c.json({ success: true, data: { operations: executedOps, summary: `Confirmed ${executedOps.length} action${executedOps.length !== 1 ? 's' : ''}.` } });
});

export default voiceCommand;
