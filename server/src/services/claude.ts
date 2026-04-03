import Anthropic from '@anthropic-ai/sdk';

let client: Anthropic | null = null;
let currentKey = '';

export function setAnthropicKey(key: string): void {
  if (key !== currentKey) {
    currentKey = key;
    client = null; // Force re-creation
  }
}

function getClient(): Anthropic {
  if (!client) {
    if (!currentKey) {
      throw new Error('Anthropic API key not configured');
    }
    client = new Anthropic({ apiKey: currentKey });
  }
  return client;
}

// ---------- Analyze Transcript ----------

interface AnalyzeContext {
  taskTitle: string;
  substeps: { id: string; text: string; completed: boolean }[];
  recentLogs: string[];
  rawTranscript: string;
}

interface AnalyzeResult {
  cleaned_text: string;
  confidence: number;
  completed_substeps: { id: string; confidence: number }[];
  suggested_substeps: string[];
}

export async function analyzeTranscript(context: AnalyzeContext): Promise<AnalyzeResult> {
  const ai = getClient();

  const substepList = context.substeps
    .map((s) => `- [${s.completed ? 'x' : ' '}] (id: ${s.id}) ${s.text}`)
    .join('\n');

  const recentLogList = context.recentLogs.map((l) => `- ${l}`).join('\n');

  const response = await ai.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 1024,
    system: `You are analyzing a voice-transcribed work log entry for a task tracking app.

Given the task context and the new transcript, return a JSON object with:
1. "cleaned_text": Convert the transcript into a concise changelog-style entry. Write in past tense, third person (e.g. "Downloaded bank statements and imported into Excel"). Remove filler words, false starts, and verbal tics. Distill to the essential actions taken. Keep it to 1-2 sentences max. No commentary or labels.
2. "confidence": A number from 0 to 1 representing your overall confidence in the accuracy of this analysis (how clearly the transcript maps to the task context).
3. "completed_substeps": Array of objects { "id": "<substep_id>", "confidence": <0-1> } for substeps the transcript indicates were finished. The confidence score (0-1) represents how certain you are that this specific substep was completed. Only include substeps you believe were completed. Return an empty array if none.
4. "suggested_substeps": Array of 1-2 brief, specific next sub-steps the user hasn't mentioned. Empty array if none are obvious.

Return ONLY valid JSON. No markdown, no code fences, no commentary.`,
    messages: [
      {
        role: 'user',
        content: `Task: ${context.taskTitle}

Current sub-steps:
${substepList || '(none)'}

Recent log entries:
${recentLogList || '(none)'}

New transcript to analyze:
"${context.rawTranscript}"`,
      },
    ],
  });

  const text = response.content[0].type === 'text' ? response.content[0].text : '';

  try {
    const parsed = JSON.parse(text);
    return {
      cleaned_text: typeof parsed.cleaned_text === 'string' ? parsed.cleaned_text : context.rawTranscript,
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.5,
      completed_substeps: Array.isArray(parsed.completed_substeps)
        ? parsed.completed_substeps.filter(
            (s: unknown) =>
              typeof s === 'object' && s !== null &&
              typeof (s as Record<string, unknown>).id === 'string' &&
              typeof (s as Record<string, unknown>).confidence === 'number',
          )
        : [],
      suggested_substeps: Array.isArray(parsed.suggested_substeps)
        ? parsed.suggested_substeps.filter((s: unknown) => typeof s === 'string')
        : [],
    };
  } catch {
    return {
      cleaned_text: context.rawTranscript,
      confidence: 0.5,
      completed_substeps: [],
      suggested_substeps: [],
    };
  }
}

// ---------- Parse New Task Transcript ----------

interface ParseResult {
  title: string;
  substeps: string[];
}

export async function parseNewTaskTranscript(rawTranscript: string): Promise<ParseResult> {
  const ai = getClient();

  const response = await ai.messages.create({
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
    messages: [
      { role: 'user', content: `Transcript: "${rawTranscript}"` },
    ],
  });

  const text = response.content[0].type === 'text' ? response.content[0].text : '';

  try {
    const parsed = JSON.parse(text);
    return {
      title: typeof parsed.title === 'string' ? parsed.title : rawTranscript.slice(0, 50),
      substeps: Array.isArray(parsed.substeps)
        ? parsed.substeps.filter((s: unknown) => typeof s === 'string').slice(0, 5)
        : [],
    };
  } catch {
    return {
      title: rawTranscript.slice(0, 50),
      substeps: [],
    };
  }
}

// ---------- Generate Session Summary ----------

interface SummaryContext {
  taskTitle: string;
  substeps: { text: string; completed: boolean }[];
  sessionLogs: { text: string }[];
}

export async function generateSessionSummary(context: SummaryContext): Promise<string | null> {
  if (context.sessionLogs.length === 0) {
    return null;
  }

  const ai = getClient();

  const substepList = context.substeps
    .map((s) => `- [${s.completed ? 'x' : ' '}] ${s.text}`)
    .join('\n');

  const logList = context.sessionLogs.map((e) => `- ${e.text}`).join('\n');

  const response = await ai.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 512,
    system: 'Summarize this work session concisely: what was accomplished, what\'s still pending, and what the likely next step is. 2-4 sentences max. Return only the summary text, no formatting or labels.',
    messages: [
      {
        role: 'user',
        content: `Task: ${context.taskTitle}

Sub-steps:
${substepList || '(none)'}

Session log:
${logList}`,
      },
    ],
  });

  const text = response.content[0].type === 'text' ? response.content[0].text : '';
  return text.trim() || null;
}
