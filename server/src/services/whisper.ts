import OpenAI from 'openai';
import { writeFile, unlink, mkdir } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

let client: OpenAI | null = null;
let currentKey = '';

export function setOpenAIKey(key: string): void {
  if (key !== currentKey) {
    currentKey = key;
    client = null;
  }
}

function getClient(): OpenAI {
  if (!client) {
    if (!currentKey) {
      throw new Error('OpenAI API key not configured');
    }
    client = new OpenAI({ apiKey: currentKey });
  }
  return client;
}

/**
 * Transcribe an audio buffer using Whisper API.
 *
 * Expects WebM/Opus or MP4 audio.
 * Writes to a temp file, streams it to OpenAI, then cleans up.
 */
export async function transcribeAudio(audioBuffer: Buffer, mimeType?: string): Promise<string> {
  // Reject tiny buffers (silence/empty)
  if (audioBuffer.length < 1024) {
    throw new Error('Recording too short or empty');
  }

  // Determine file extension from MIME type
  const ext = mimeType?.includes('mp4') ? 'mp4'
    : mimeType?.includes('mpeg') ? 'mp3'
    : mimeType?.includes('ogg') ? 'ogg'
    : mimeType?.includes('wav') ? 'wav'
    : 'webm';

  const tempDir = join(tmpdir(), 'focus-audio');
  await mkdir(tempDir, { recursive: true });
  const tempPath = join(tempDir, `${randomUUID()}.${ext}`);

  try {
    await writeFile(tempPath, audioBuffer);

    const openai = getClient();
    const transcription = await openai.audio.transcriptions.create({
      model: 'whisper-1',
      file: createReadStream(tempPath),
    });

    const text = transcription.text?.trim();
    if (!text || text.length < 3) {
      throw new Error('Transcription was empty or too short');
    }

    return text;
  } finally {
    // Always clean up temp file
    await unlink(tempPath).catch(() => {});
  }
}
