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

export interface CandidateTask {
  id: string;
  title: string;
}

export interface TranscriptAnalysis {
  cleaned_text: string;
  task_match: {
    fits_current_task: boolean;
    confidence: number;
    suggested_task_id: string | null;
  };
  completed_substeps: Array<{ id: string; confidence: number }>;
  new_done_items: string[];
  new_todo_items: string[];
}

interface AnalyzeContext {
  taskId: string;
  taskTitle: string;
  substeps: Array<{ id: string; text: string; completed: boolean }>;
  recentLogs: Array<{ text: string; created_at: string }>;
  candidateTasks: CandidateTask[];
  rawTranscript: string;
}

// Hard cap on any substep/item title Claude produces. Keeps a misbehaving
// model response from flooding the DB or breaking UI layout.
const MAX_SUBSTEP_LENGTH = 200;

function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0.5;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

interface SummaryContext {
  taskTitle: string;
  substeps: Array<{ text: string; completed: boolean }>;
  sessionLogs: Array<{ text: string; created_at: string }>;
}

export interface PeriodSummaryContext {
  startDate: string;
  endDate: string;
  tasksByGroup: Array<{
    groupName: string;
    tasks: Array<{ title: string; description: string | null; logTexts: string[] }>;
  }>;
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

    const candidateList = context.candidateTasks
      .filter(t => t.id !== context.taskId)
      .map(t => `- (id: ${t.id}) ${t.title}`)
      .join('\n');

    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 1024,
      system: `You are analyzing a voice-transcribed work log for a task-tracking app.

The user is currently viewing a specific task and just spoke about their work. Your job is to figure out:
- Whether they're actually talking about the current task or might be on the wrong one
- Which existing sub-steps they completed
- Any NEW things they said they finished ("I did X") that don't match existing sub-steps
- Any NEW things they said they still need to do ("I need to X", "still have to X")

Return a JSON object with this exact shape:
{
  "cleaned_text": "<concise past-tense changelog sentence, 1-2 sentences max, no filler words>",
  "task_match": {
    "fits_current_task": <boolean>,
    "confidence": <number 0-1 — how certain you are of fits_current_task>,
    "suggested_task_id": <string or null — id of a candidate task that fits better, or null>
  },
  "completed_substeps": [ { "id": "<existing_substep_id>", "confidence": <0-1> } ],
  "new_done_items": [ "<brief actionable past-tense item>", ... ],
  "new_todo_items": [ "<brief actionable future item>", ... ]
}

CRITICAL rules:
- "new_done_items" are things the user DID that are NOT already in the sub-step list. Do not duplicate existing sub-steps here.
- "new_todo_items" are things the user said they still HAVE TO DO. Only include if clearly stated ("I need to", "still have to", "then I'll", "after that"). Never invent or suggest unprompted.
- If the transcript clearly describes work on a DIFFERENT task from the candidate list, set fits_current_task=false and put that candidate's id in suggested_task_id.
- If the user only vaguely described work, default fits_current_task=true and keep confidence low.
- Keep item titles short (under 8 words), imperative-ish, no numbering. Capitalize the first letter of each item.
- cleaned_text should be a proper sentence: capitalize first letter, end with period.
- Return ONLY valid JSON. No markdown, no code fences, no commentary.`,
      messages: [{
        role: 'user',
        content: `Current task: (id: ${context.taskId}) ${context.taskTitle}

Current sub-steps:
${substepsList || '(none)'}

Recent log entries on this task:
${recentLogsList || '(none)'}

Other active tasks the user has (candidates if this seems mismatched):
${candidateList || '(none)'}

New voice transcript to analyze:
"${context.rawTranscript}"`,
      }],
    });

    const text = response.content[0].type === 'text' ? response.content[0].text : '';
    return parseAnalyzeResult(text, context.rawTranscript);
  } catch (error) {
    console.error('[claude] analyzeTranscript failed:', error);
    return null;
  }
}

export function parseAnalyzeResult(jsonText: string, fallbackText: string): TranscriptAnalysis {
  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const match = (parsed.task_match ?? {}) as Record<string, unknown>;
    return {
      cleaned_text: typeof parsed.cleaned_text === 'string' ? parsed.cleaned_text : fallbackText,
      task_match: {
        fits_current_task: match.fits_current_task !== false,
        confidence: typeof match.confidence === 'number' ? clamp01(match.confidence) : 0.5,
        suggested_task_id: typeof match.suggested_task_id === 'string' ? match.suggested_task_id : null,
      },
      completed_substeps: Array.isArray(parsed.completed_substeps)
        ? parsed.completed_substeps.filter(
            (s: unknown): s is { id: string; confidence: number } =>
              typeof s === 'object' && s !== null &&
              typeof (s as Record<string, unknown>).id === 'string' &&
              typeof (s as Record<string, unknown>).confidence === 'number',
          ).map((s) => ({ id: s.id, confidence: clamp01(s.confidence) }))
        : [],
      new_done_items: Array.isArray(parsed.new_done_items)
        ? parsed.new_done_items
            .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
            .slice(0, 10)
            .map((s) => s.trim().slice(0, MAX_SUBSTEP_LENGTH))
        : [],
      new_todo_items: Array.isArray(parsed.new_todo_items)
        ? parsed.new_todo_items
            .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
            .slice(0, 10)
            .map((s) => s.trim().slice(0, MAX_SUBSTEP_LENGTH))
        : [],
    };
  } catch {
    return {
      cleaned_text: fallbackText,
      task_match: { fits_current_task: true, confidence: 0.5, suggested_task_id: null },
      completed_substeps: [],
      new_done_items: [],
      new_todo_items: [],
    };
  }
}

// ─── New Task Parsing ────────────────────────────────────────────────

export interface ParsedNewTask {
  title: string;
  substeps: string[];
  possible_duplicate_of: { id: string; confidence: number } | null;
}

export async function parseNewTaskTranscript(
  rawTranscript: string,
  existingTasks: CandidateTask[] = [],
): Promise<ParsedNewTask | null> {
  if (!currentAnthropicKey && !process.env.ANTHROPIC_API_KEY) return null;

  try {
    const anthropic = getClient();

    const existingList = existingTasks
      .map(t => `- (id: ${t.id}) ${t.title}`)
      .join('\n');

    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 512,
      system: `You are parsing a voice transcript where someone describes a new task they're about to work on.

Return JSON with:
1. "title": A concise task title (2-6 words) in Title Case, capturing what they're doing.
2. "substeps": Array of sub-steps the user EXPLICITLY mentioned. Brief, actionable, under 10 words each, capitalize first letter. Max 5. If they didn't break it down, return [].
3. "possible_duplicate_of": If one of the user's existing active tasks clearly matches what they just described (same work, same project), return { "id": "<existing_task_id>", "confidence": <0-1> }. Only set this if you're reasonably sure (>0.6) it's the same task. Otherwise null.

CRITICAL:
- Do NOT invent or infer sub-steps the user didn't mention.
- Only flag a duplicate if the existing task title clearly refers to the same work.

Return ONLY valid JSON. No markdown, no code fences, no commentary.`,
      messages: [{
        role: 'user',
        content: `Existing active tasks:
${existingList || '(none)'}

New transcript:
"${rawTranscript}"`,
      }],
    });

    const text = response.content[0].type === 'text' ? response.content[0].text : '';
    return parseNewTaskResult(text, rawTranscript);
  } catch (error) {
    console.error('[claude] parseNewTaskTranscript failed:', error);
    return null;
  }
}

export function parseNewTaskResult(jsonText: string, fallbackTranscript: string): ParsedNewTask {
  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const dup = parsed.possible_duplicate_of as Record<string, unknown> | null | undefined;
    return {
      title: typeof parsed.title === 'string' ? parsed.title : fallbackTranscript.slice(0, 50),
      substeps: Array.isArray(parsed.substeps)
        ? parsed.substeps.filter((s: unknown): s is string => typeof s === 'string').slice(0, 5)
        : [],
      possible_duplicate_of:
        dup && typeof dup.id === 'string' && typeof dup.confidence === 'number'
          ? { id: dup.id, confidence: clamp01(dup.confidence) }
          : null,
    };
  } catch {
    return {
      title: fallbackTranscript.slice(0, 50),
      substeps: [],
      possible_duplicate_of: null,
    };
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

// ─── Period Summary (Reports) ──────────────────────────────────────

export async function generatePeriodSummary(context: PeriodSummaryContext): Promise<string | null> {
  if (!currentAnthropicKey && !process.env.ANTHROPIC_API_KEY) return null;

  const totalTasks = context.tasksByGroup.reduce((sum, g) => sum + g.tasks.length, 0);
  if (totalTasks === 0) return null;

  try {
    const anthropic = getClient();

    const groupSections = context.tasksByGroup.map((g) => {
      const taskLines = g.tasks.map((t) => {
        const desc = t.description ? ` — ${t.description}` : '';
        const logs = t.logTexts.length > 0 ? `\n    Logs: ${t.logTexts.join('; ')}` : '';
        return `  - ${t.title}${desc}${logs}`;
      }).join('\n');
      return `${g.groupName}:\n${taskLines}`;
    }).join('\n\n');

    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 512,
      system: `Summarize what was accomplished during this work period. Be concise and specific — focus on outcomes, not process. Group insights by project area when helpful. 2-4 sentences max. No headers, bullet points, or labels. Just clean prose.`,
      messages: [{
        role: 'user',
        content: `Period: ${context.startDate} to ${context.endDate}\n\nCompleted work:\n${groupSections}`,
      }],
    });

    const text = response.content[0].type === 'text' ? response.content[0].text : '';
    return text.trim() || null;
  } catch (error) {
    console.error('[claude] generatePeriodSummary failed:', error);
    return null;
  }
}
