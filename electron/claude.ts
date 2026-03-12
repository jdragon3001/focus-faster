import Anthropic from '@anthropic-ai/sdk';

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!client) {
    client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }
  return client;
}

// ─── Types ──────────────────────────────────────────────────────────

interface TranscriptAnalysis {
  cleaned_text: string;
  completed_substep_ids: string[];
  suggested_substeps: string[];
}

interface AnalyzeContext {
  taskTitle: string;
  substeps: Array<{ id: string; text: string; completed: boolean }>;
  recentLogs: Array<{ text: string; created_at: string }>;
  rawTranscript: string;
}

interface SummaryContext {
  taskTitle: string;
  substeps: Array<{ text: string; completed: boolean }>;
  sessionLogs: Array<{ text: string; created_at: string }>;
}

// ─── Transcript Analysis ────────────────────────────────────────────

export async function analyzeTranscript(context: AnalyzeContext): Promise<TranscriptAnalysis | null> {
  if (!process.env.ANTHROPIC_API_KEY) return null;

  try {
    const anthropic = getClient();

    const substepsList = context.substeps
      .map(s => `- [${s.completed ? 'x' : ' '}] (id: ${s.id}) ${s.text}`)
      .join('\n');

    const recentLogsList = context.recentLogs
      .map(l => `- ${l.text}`)
      .join('\n');

    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 1024,
      system: `You are analyzing a voice-transcribed work log entry for a task tracking app.

Given the task context and the new transcript, return a JSON object with:
1. "cleaned_text": The transcript with grammar and filler words fixed. Preserve meaning exactly. Just the cleaned text, no commentary.
2. "completed_substep_ids": Array of substep IDs that the transcript clearly and unambiguously indicates were finished. Only include if you are highly confident. When in doubt, do not include. Return an empty array if none.
3. "suggested_substeps": Array of 1-2 brief, specific next sub-steps the user hasn't mentioned. Empty array if none are obvious.

Return ONLY valid JSON. No markdown, no code fences, no commentary.`,
      messages: [{
        role: 'user',
        content: `Task: ${context.taskTitle}

Current sub-steps:
${substepsList || '(none)'}

Recent log entries:
${recentLogsList || '(none)'}

New transcript to analyze:
"${context.rawTranscript}"`,
      }],
    });

    const text = response.content[0].type === 'text' ? response.content[0].text : '';
    const parsed = JSON.parse(text) as TranscriptAnalysis;

    // Validate shape — fallback for each field independently
    return {
      cleaned_text: typeof parsed.cleaned_text === 'string' ? parsed.cleaned_text : context.rawTranscript,
      completed_substep_ids: Array.isArray(parsed.completed_substep_ids) ? parsed.completed_substep_ids : [],
      suggested_substeps: Array.isArray(parsed.suggested_substeps) ? parsed.suggested_substeps : [],
    };
  } catch (error) {
    console.error('[claude] analyzeTranscript failed:', error);
    return null;
  }
}

// ─── Session Summary ────────────────────────────────────────────────

export async function generateSessionSummary(context: SummaryContext): Promise<string | null> {
  if (!process.env.ANTHROPIC_API_KEY) return null;

  try {
    const anthropic = getClient();

    const substepsList = context.substeps
      .map(s => `- [${s.completed ? 'x' : ' '}] ${s.text}`)
      .join('\n');

    const logsList = context.sessionLogs
      .map(l => `- ${l.text}`)
      .join('\n');

    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 512,
      system: 'Summarize this work session concisely: what was accomplished, what\'s still pending, and what the likely next step is. 2-4 sentences max. Return only the summary text, no formatting or labels.',
      messages: [{
        role: 'user',
        content: `Task: ${context.taskTitle}

Sub-steps:
${substepsList || '(none)'}

Session log:
${logsList || '(no entries)'}`,
      }],
    });

    const text = response.content[0].type === 'text' ? response.content[0].text : '';
    return text.trim() || null;
  } catch (error) {
    console.error('[claude] generateSessionSummary failed:', error);
    return null;
  }
}
