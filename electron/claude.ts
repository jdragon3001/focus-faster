import Anthropic from '@anthropic-ai/sdk';

let client: Anthropic | null = null;
let currentAnthropicKey = '';

export function setAnthropicKey(key: string): void {
  if (key !== currentAnthropicKey) {
    currentAnthropicKey = key;
    client = null; // force re-creation with new key
  }
}

function getClient(): Anthropic {
  if (!client) {
    client = new Anthropic({ apiKey: currentAnthropicKey || process.env.ANTHROPIC_API_KEY });
  }
  return client;
}

// ─── Types ──────────────────────────────────────────────────────────

interface TranscriptAnalysis {
  cleaned_text: string;
  confidence: number;
  completed_substeps: Array<{ id: string; confidence: number }>;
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
  if (!currentAnthropicKey && !process.env.ANTHROPIC_API_KEY) return null;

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
1. "cleaned_text": Convert the transcript into a concise changelog-style entry. Write in past tense, third person (e.g. "Downloaded bank statements and imported into Excel"). Remove filler words, false starts, and verbal tics. Distill to the essential actions taken. Keep it to 1-2 sentences max. No commentary or labels.
2. "confidence": A number from 0 to 1 representing your overall confidence in the accuracy of this analysis (how clearly the transcript maps to the task context).
3. "completed_substeps": Array of objects { "id": "<substep_id>", "confidence": <0-1> } for substeps the transcript indicates were finished. The confidence score (0-1) represents how certain you are that this specific substep was completed. Only include substeps you believe were completed. Return an empty array if none.
4. "suggested_substeps": Array of 1-2 brief, specific next sub-steps the user hasn't mentioned. Empty array if none are obvious.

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
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.5,
      completed_substeps: Array.isArray(parsed.completed_substeps)
        ? parsed.completed_substeps.filter(
            (s): s is { id: string; confidence: number } =>
              typeof s === 'object' && s !== null && typeof s.id === 'string' && typeof s.confidence === 'number'
          )
        : [],
      suggested_substeps: Array.isArray(parsed.suggested_substeps) ? parsed.suggested_substeps : [],
    };
  } catch (error) {
    console.error('[claude] analyzeTranscript failed:', error);
    return null;
  }
}

// ─── New Task Parsing ────────────────────────────────────────────────

interface ParsedNewTask {
  title: string;
  substeps: string[];
}

export async function parseNewTaskTranscript(rawTranscript: string): Promise<ParsedNewTask | null> {
  if (!currentAnthropicKey && !process.env.ANTHROPIC_API_KEY) return null;

  try {
    const anthropic = getClient();

    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 512,
      system: `You are parsing a voice transcript where someone describes a new task they're about to work on.

Extract:
1. "title": A concise task title (2-6 words) capturing what they're doing.
2. "substeps": An array of sub-steps or milestones the user EXPLICITLY mentioned. Each should be brief and actionable (under 10 words). Maximum 5 substeps.

CRITICAL: Only include sub-steps the user actually described. If they just said what they're working on with no breakdown, return an empty array. Do NOT invent, infer, or suggest sub-steps they didn't mention.

Examples:
- "I'm doing homework for F420" → title: "Complete F420 homework", substeps: []
- "I'm doing homework for F420, I need to finish the reading, write the essay, and submit it" → title: "Complete F420 homework", substeps: ["Finish the reading", "Write the essay", "Submit assignment"]

Return ONLY valid JSON. No markdown, no code fences, no commentary.`,
      messages: [{
        role: 'user',
        content: `Transcript: "${rawTranscript}"`,
      }],
    });

    const text = response.content[0].type === 'text' ? response.content[0].text : '';
    const parsed = JSON.parse(text) as ParsedNewTask;

    return {
      title: typeof parsed.title === 'string' ? parsed.title : rawTranscript.slice(0, 50),
      substeps: Array.isArray(parsed.substeps) ? parsed.substeps.filter(s => typeof s === 'string').slice(0, 5) : [],
    };
  } catch (error) {
    console.error('[claude] parseNewTaskTranscript failed:', error);
    return null;
  }
}

// ─── Session Summary ────────────────────────────────────────────────

export async function generateSessionSummary(context: SummaryContext): Promise<string | null> {
  if (!currentAnthropicKey && !process.env.ANTHROPIC_API_KEY) return null;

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
