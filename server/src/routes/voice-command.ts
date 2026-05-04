import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { randomUUID } from 'node:crypto';
import { authMiddleware } from '../middleware/auth.js';
import { transcribeAudio } from '../services/whisper.js';
import { executeVoiceCommand } from '../services/voice-command.js';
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

export default voiceCommand;
