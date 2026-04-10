import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { randomUUID } from 'node:crypto';
import { getDb } from '../db/connection.js';
import { authMiddleware } from '../middleware/auth.js';
import { transcribeAudio } from '../services/whisper.js';
import { analyzeTranscript, parseNewTaskTranscript } from '../services/claude.js';
import { emitEvent } from '../lib/events.js';
import { transformSubstep } from '../lib/transforms.js';
import { logger } from '../lib/logger.js';
import type { AppEnv, SubStep, LogEntry, Task } from '../types.js';

const audio = new Hono<AppEnv>();
audio.use('*', authMiddleware());

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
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

// POST /audio/transcribe — submit audio for an existing task+session
audio.post('/transcribe', async (c) => {
  const userId = c.get('userId');
  const db = getDb();

  const body = await c.req.parseBody();
  const file = body['audio'];
  const taskId = body['taskId'] as string;
  const sessionId = body['sessionId'] as string;

  if (!taskId || !sessionId) {
    throw new HTTPException(400, { message: 'taskId and sessionId are required' });
  }

  validateAudioFile(file);

  // Verify task ownership
  const task = db.prepare(
    'SELECT * FROM tasks WHERE id = ? AND user_id = ?',
  ).get(taskId, userId) as Task | undefined;
  if (!task) {
    throw new HTTPException(404, { message: 'Task not found' });
  }

  // Verify session belongs to task
  const session = db.prepare(
    'SELECT id FROM sessions WHERE id = ? AND task_id = ?',
  ).get(sessionId, taskId);
  if (!session) {
    throw new HTTPException(404, { message: 'Session not found' });
  }

  // Transcribe with Whisper
  const audioBuffer = Buffer.from(await file.arrayBuffer());
  let transcript: string;
  try {
    transcript = await transcribeAudio(audioBuffer, file.type);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Transcription failed';
    throw new HTTPException(422, { message });
  }

  // Save raw log entry immediately
  const entryId = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO log_entries (id, task_id, session_id, transcript, cleaned_text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(entryId, taskId, sessionId, transcript, null, now);

  const logEntry = db.prepare('SELECT * FROM log_entries WHERE id = ?').get(entryId) as LogEntry;

  emitEvent(userId, 'log-entry-created', { taskId, entry: logEntry });

  // Fire Claude analysis asynchronously — don't block the response
  const substeps = db.prepare(
    'SELECT * FROM substeps WHERE task_id = ? ORDER BY "order" ASC',
  ).all(taskId) as SubStep[];

  const recentLogs = db.prepare(
    'SELECT cleaned_text, transcript FROM log_entries WHERE task_id = ? ORDER BY created_at DESC LIMIT 5',
  ).all(taskId) as { cleaned_text: string | null; transcript: string }[];

  // Candidate active tasks for wrong-task detection. Cap to recent 20
  // so the prompt doesn't get huge for users with lots of tasks.
  const candidateTasks = db.prepare(
    `SELECT id, title FROM tasks
     WHERE user_id = ? AND status = 'active' AND id != ?
     ORDER BY created_at DESC LIMIT 20`,
  ).all(userId, taskId) as { id: string; title: string }[];

  analyzeTranscript({
    taskId,
    taskTitle: task.title,
    substeps: substeps.map((s) => ({
      id: s.id,
      text: s.text,
      completed: Boolean(s.completed),
    })),
    recentLogs: recentLogs.map((l) => l.cleaned_text || l.transcript),
    candidateTasks,
    rawTranscript: transcript,
  }).then((result) => {
    // Update cleaned_text
    db.prepare('UPDATE log_entries SET cleaned_text = ? WHERE id = ?').run(result.cleaned_text, entryId);
    emitEvent(userId, 'transcript-analyzed', {
      taskId,
      entryId,
      cleaned_text: result.cleaned_text,
    });

    // Wrong-task detection — surface only when we're reasonably confident.
    if (
      !result.task_match.fits_current_task &&
      result.task_match.confidence >= 0.6 &&
      result.task_match.suggested_task_id
    ) {
      const suggested = candidateTasks.find((t) => t.id === result.task_match.suggested_task_id);
      if (suggested) {
        emitEvent(userId, 'task-mismatch', {
          entryId,
          currentTaskId: taskId,
          suggestedTaskId: suggested.id,
          suggestedTaskTitle: suggested.title,
          confidence: result.task_match.confidence,
        });
      }
    }

    // Handle existing-substep completions
    for (const completed of result.completed_substeps) {
      if (completed.confidence >= 0.85) {
        const completedNow = new Date().toISOString();
        db.prepare(
          'UPDATE substeps SET completed = 1, completed_at = ? WHERE id = ? AND task_id = ? AND completed = 0',
        ).run(completedNow, completed.id, taskId);

        const updated = db.prepare('SELECT * FROM substeps WHERE id = ?').get(completed.id) as SubStep | undefined;
        if (updated) {
          emitEvent(userId, 'substep-updated', { taskId, substep: transformSubstep(updated) });
        }
      } else {
        emitEvent(userId, 'completion-suggestion', {
          substepId: completed.id,
          substepText: substeps.find((s) => s.id === completed.id)?.text ?? '',
        });
      }
    }

    // Auto-insert new DONE items as already-completed substeps.
    // Order = max(existing) + N * 1000 to append.
    const maxOrderRow = db.prepare(
      'SELECT COALESCE(MAX("order"), 0) as max FROM substeps WHERE task_id = ?',
    ).get(taskId) as { max: number };
    let nextOrder = maxOrderRow.max + 1000;
    const insertSubstep = db.prepare(
      'INSERT INTO substeps (id, task_id, text, completed, completed_at, "order", created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );

    for (const title of result.new_done_items) {
      const id = randomUUID();
      const ts = new Date().toISOString();
      insertSubstep.run(id, taskId, title, 1, ts, nextOrder, ts);
      nextOrder += 1000;
      const row = db.prepare('SELECT * FROM substeps WHERE id = ?').get(id) as SubStep;
      emitEvent(userId, 'substep-created', { taskId, substep: transformSubstep(row) });
    }

    for (const title of result.new_todo_items) {
      const id = randomUUID();
      const ts = new Date().toISOString();
      insertSubstep.run(id, taskId, title, 0, null, nextOrder, ts);
      nextOrder += 1000;
      const row = db.prepare('SELECT * FROM substeps WHERE id = ?').get(id) as SubStep;
      emitEvent(userId, 'substep-created', { taskId, substep: transformSubstep(row) });
    }
  }).catch((err) => {
    logger.error('Claude analysis failed', err, { taskId, entryId });
  });

  // Return immediately with raw transcript
  return c.json({
    success: true,
    data: { transcript, logEntry },
  });
});

// POST /audio/new-task — transcribe audio and create a new task from it
audio.post('/new-task', async (c) => {
  const userId = c.get('userId');
  const db = getDb();

  const body = await c.req.parseBody();
  const file = body['audio'];
  const groupId = body['group_id'] as string | undefined;

  validateAudioFile(file);

  // Transcribe with Whisper
  const audioBuffer = Buffer.from(await file.arrayBuffer());
  let transcript: string;
  try {
    transcript = await transcribeAudio(audioBuffer, file.type);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Transcription failed';
    throw new HTTPException(422, { message });
  }

  // Parse task from transcript — this one we DO await (same as Electron app).
  // Pass existing active tasks so Claude can flag likely duplicates.
  const existingTasks = db.prepare(
    `SELECT id, title FROM tasks WHERE user_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 20`,
  ).all(userId) as { id: string; title: string }[];

  let title: string;
  let substepTexts: string[];
  let possibleDuplicate: { id: string; confidence: number } | null = null;
  try {
    const parsed = await parseNewTaskTranscript(transcript, existingTasks);
    title = parsed.title;
    substepTexts = parsed.substeps;
    possibleDuplicate = parsed.possible_duplicate_of;
  } catch {
    // Fallback: use raw transcript
    title = transcript.slice(0, 80);
    substepTexts = [];
  }

  // Resolve group — verify ownership if provided
  let resolvedGroupId = groupId;
  if (resolvedGroupId) {
    const group = db.prepare(
      'SELECT id FROM groups WHERE id = ? AND user_id = ?',
    ).get(resolvedGroupId, userId);
    if (!group) {
      throw new HTTPException(404, { message: 'Group not found' });
    }
  } else {
    const defaultGroup = db.prepare(
      'SELECT id FROM groups WHERE user_id = ? AND is_default = 1',
    ).get(userId) as { id: string } | undefined;
    if (!defaultGroup) {
      throw new HTTPException(500, { message: 'No default group found' });
    }
    resolvedGroupId = defaultGroup.id;
  }

  // Create task + session + substeps in a transaction
  const now = new Date().toISOString();
  const taskId = randomUUID();
  const sessionId = randomUUID();

  const txn = db.transaction(() => {
    db.prepare(
      'INSERT INTO tasks (id, user_id, group_id, title, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(taskId, userId, resolvedGroupId, title, 'active', now);

    db.prepare(
      'INSERT INTO sessions (id, task_id, started_at, last_heartbeat_at) VALUES (?, ?, ?, ?)',
    ).run(sessionId, taskId, now, now);

    for (let i = 0; i < substepTexts.length; i++) {
      db.prepare(
        'INSERT INTO substeps (id, task_id, text, completed, "order", created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(randomUUID(), taskId, substepTexts[i], 0, (i + 1) * 1000, now);
    }
  });
  txn();

  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as Task;
  const createdSubsteps = db.prepare(
    'SELECT * FROM substeps WHERE task_id = ? ORDER BY "order" ASC',
  ).all(taskId) as SubStep[];

  emitEvent(userId, 'task-created', { task });

  if (possibleDuplicate && possibleDuplicate.confidence >= 0.6) {
    const existing = existingTasks.find((t) => t.id === possibleDuplicate.id);
    if (existing) {
      emitEvent(userId, 'possible-duplicate', {
        newTaskId: task.id,
        newTaskTitle: task.title,
        existingTaskId: existing.id,
        existingTaskTitle: existing.title,
        confidence: possibleDuplicate.confidence,
      });
    }
  }

  return c.json({
    success: true,
    data: { task, substeps: createdSubsteps.map(transformSubstep), transcript },
  }, 201);
});

export default audio;
