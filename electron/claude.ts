import Anthropic from '@anthropic-ai/sdk';

// Single source of truth for the Claude model used by the main process.
//
// Pinned to a dated version deliberately: undated aliases (claude-sonnet-5)
// float onto new releases, which silently changes behaviour of prompts tuned for
// structured JSON extraction. Dated IDs are eventually retired, though — the
// previous pin, claude-sonnet-4-20250514, started returning 404 not_found_error
// once it was withdrawn, taking voice logging down with no code change on our
// side. If you see that error, list the current models with:
//
//   curl https://api.anthropic.com/v1/models \
//     -H "x-api-key: $ANTHROPIC_API_KEY" -H "anthropic-version: 2023-06-01"
export const CLAUDE_MODEL = 'claude-sonnet-4-5-20250929';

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
  discard: boolean;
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

const CANCEL_PATTERNS = [
  /^cancel[.!]?$/i,
  /^never\s?mind/i,
  /^scratch\s+that/i,
  /^disregard/i,
  /^forget\s+(it|that|this)/i,
  /don'?t\s+(record|save|log|submit|do)\s+(this|that|it|anything)/i,
  /cancel\s+(this\s+)?(recording|entry|log|update)/i,
  /stop\s+(this\s+)?(recording|entry|log)/i,
  /^(oops|whoops|nope|nah)\s*[.!]?$/i,
];

export function isCancelIntent(transcript: string): boolean {
  const trimmed = transcript.trim();
  if (trimmed.length === 0) return false;
  return CANCEL_PATTERNS.some((p) => p.test(trimmed));
}

function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0.5;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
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
      model: CLAUDE_MODEL,
      max_tokens: 1024,
      system: `You are analyzing a voice-transcribed work log for a task-tracking app.

The user is currently viewing a specific task and just spoke about their work. Your job is to figure out:
- Whether they're actually talking about the current task or might be on the wrong one
- Which existing sub-steps they completed
- Any NEW things they said they finished ("I did X") that don't match existing sub-steps
- Any NEW things they said they still need to do ("I need to X", "still have to X")

Return a JSON object with this exact shape:
{
  "discard": <boolean — true if this entry should NOT be saved>,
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
- "discard" should be true when:
  1. The transcript is genuinely unintelligible (garbled, background noise, gibberish)
  2. The user RETRACTED or CANCELLED what they said within the transcript itself. Listen for phrases like "never mind", "cancel that", "scratch that", "don't record this", "no wait, forget that", "actually no", etc. If the user started describing work but then said to cancel/ignore/discard it, set discard=true — they changed their mind.
  If the user said coherent work content and did NOT retract it, set discard=false.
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
      discard: parsed.discard === true,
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
      discard: false,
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
  discard: boolean;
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
      model: CLAUDE_MODEL,
      max_tokens: 512,
      system: `You are parsing a voice transcript where someone describes a new task they're about to work on.

Return JSON with:
1. "discard": true if:
   - The transcript does NOT describe actionable work (garbled nonsense, sentence fragments with no task intent like "it might be" or "I think maybe", filler words, conversational asides)
   - The user RETRACTED what they said — they started describing a task but then said "never mind", "cancel that", "scratch that", "don't record this", "no wait", "actually no", etc. If they changed their mind, discard it.
   A valid task must describe a specific activity or deliverable. Err on the side of discarding when unsure.
2. "title": A concise task title (2-6 words) in Title Case, capturing what they're doing. Must describe an action or deliverable, not a sentence fragment. (Ignored if discard is true.)
3. "substeps": Array of sub-steps the user EXPLICITLY mentioned. Brief, actionable, under 10 words each, capitalize first letter. Max 5. If they didn't break it down, return [].
4. "possible_duplicate_of": If one of the user's existing active tasks clearly matches what they just described (same work, same project), return { "id": "<existing_task_id>", "confidence": <0-1> }. Only set this if you're reasonably sure (>0.6) it's the same task. Otherwise null.

CRITICAL:
- Do NOT invent or infer sub-steps the user didn't mention.
- Only flag a duplicate if the existing task title clearly refers to the same work.
- The title must make sense as a standalone task name on a to-do list. If you wouldn't write it on a sticky note as a real task, set discard=true.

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
      discard: parsed.discard === true,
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
      discard: false,
      substeps: [],
      possible_duplicate_of: null,
    };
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
      model: CLAUDE_MODEL,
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
