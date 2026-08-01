import { getCorsHeaders } from '../_shared/cors.ts';
import { getUser } from '../_shared/supabase.ts';
import { getToolsByName } from '../_shared/voice-tools.ts';
import { isCancelIntent } from '../_shared/cancel-detect.ts';
import { checkRateLimit, rateLimitResponse } from '../_shared/rate-limit.ts';
import { MAX_AUDIO_BASE64_LENGTH } from '../_shared/audio-limits.ts';
import OpenAI from 'npm:openai@4';
import Anthropic from 'npm:@anthropic-ai/sdk@0.39';
import { CLAUDE_MODEL } from '../_shared/model.ts';

const tools = getToolsByName([
  'create_task', 'complete_task', 'move_task', 'rename_task',
  'create_group', 'rename_group', 'reorder_group', 'delete_group',
  'log_update', 'quick_complete', 'ambiguous',
]);

function resolveGroupId(name: string, groups: Array<{ id: string; name: string }>): string | null {
  const normalized = name.toLowerCase().trim();
  for (const g of groups) {
    if (g.name.toLowerCase().trim() === normalized) return g.id;
  }
  for (const g of groups) {
    if (g.name.toLowerCase().includes(normalized) || normalized.includes(g.name.toLowerCase())) return g.id;
  }
  return null;
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { user, client } = await getUser(req);
    const { audio, mimeType, current_task_id, current_group_id, intent } = await req.json();

    if (!audio) {
      return new Response(JSON.stringify({ error: 'audio required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const rateLimit = await checkRateLimit(user.id, 'voice-command', 20);
    if (!rateLimit.allowed) return rateLimitResponse(req, rateLimit.retryAfter);

    if (audio.length > MAX_AUDIO_BASE64_LENGTH) {
      return new Response(JSON.stringify({ error: 'Recording too large' }), {
        status: 413,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const audioBuffer = Uint8Array.from(atob(audio), (c) => c.charCodeAt(0));
    if (audioBuffer.length < 1024) {
      return new Response(JSON.stringify({ error: 'Recording too short' }), {
        status: 422,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const ext = mimeType?.includes('mp4') || mimeType?.includes('m4a') ? 'm4a' : mimeType?.includes('ogg') ? 'ogg' : 'webm';
    const file = new File([audioBuffer], `recording.${ext}`, { type: mimeType || 'audio/webm' });
    const openai = new OpenAI({ apiKey: Deno.env.get('OPENAI_API_KEY')! });
    const transcription = await openai.audio.transcriptions.create({ model: 'whisper-1', file });
    const transcript = transcription.text?.trim();

    if (!transcript || transcript.length < 3) {
      return new Response(JSON.stringify({ error: 'Transcription empty' }), {
        status: 422,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (isCancelIntent(transcript)) {
      return new Response(JSON.stringify({ cancelled: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: activeTasks } = await client
      .from('tasks')
      .select('id, title, group_id')
      .is('ended_at', null)
      .order('created_at', { ascending: false })
      .limit(20);

    const { data: groups } = await client.from('groups').select('id, name');

    const taskList = (activeTasks ?? []).map((t) => `- (id: ${t.id}) ${t.title}`).join('\n');
    const groupList = (groups ?? []).map((g) => `- (id: ${g.id}) ${g.name}`).join('\n');

    let logUpdateContext = '';
    if (intent === 'log_update' && current_task_id) {
      const focusedTask = (activeTasks ?? []).find((t) => t.id === current_task_id);
      const { data: substeps } = await client
        .from('substeps')
        .select('text, completed')
        .eq('task_id', current_task_id)
        .order('sort_order', { ascending: true });
      const { data: recentLogs } = await client
        .from('log_entries')
        .select('cleaned_text, transcript')
        .eq('task_id', current_task_id)
        .order('created_at', { ascending: false })
        .limit(10);
      const substepList = (substeps ?? []).length > 0
        ? (substeps ?? []).map((s: { text: string; completed: boolean }) => `  - [${s.completed ? 'x' : ' '}] ${s.text}`).join('\n')
        : '  (none)';
      const logHistory = (recentLogs ?? []).length > 0
        ? (recentLogs ?? []).reverse().map((l: { cleaned_text: string | null; transcript: string }) => `  - ${l.cleaned_text || l.transcript}`).join('\n')
        : '  (none yet)';
      logUpdateContext = `\nIMPORTANT: The user clicked the voice log button inside the task "${focusedTask?.title ?? 'unknown'}" (id: ${current_task_id}).`
        + `\nTask sub-steps:\n${substepList}`
        + `\nPrevious log entries:\n${logHistory}`
        + `\nThey intend to LOG AN UPDATE to this task. You MUST ALWAYS call log_update first to record what the user said. Consider the existing logs above to avoid duplicate entries and to understand what has already been done.`
        + `\n\nCompletion detection: If the user's update also indicates the task is done, call BOTH log_update AND complete_task (in that order — log first, then complete). NEVER call complete_task without also calling log_update. Only add complete_task if ALL aspects of the task are clearly finished — consider the full task title, all incomplete sub-steps, AND the log history. If the update only covers part of the task, do NOT mark it complete.`;
    }

    const commandId = crypto.randomUUID();

    const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY')! });
    const response = await anthropic.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 1024,
      tools,
      tool_choice: { type: 'any' },
      system: `You interpret voice commands for a task-tracking app. The user's speech has been transcribed — interpret it generously when the intent is clear, even if there are transcription errors or unusual phrasing. When someone spells something out letter by letter, combine the letters into the word.

Use the provided tools to execute what the user asked for. You MUST use tools — never respond with text. You can call multiple tools if the user requested multiple things.

However, do NOT create tasks or log entries from sentence fragments, filler words, or speech that doesn't describe actual work. If the transcript is just trailing thoughts ("it might be", "I think maybe"), background noise transcription, or doesn't contain actionable content, use the ambiguous tool instead.

IMPORTANT: If the user starts describing something but then RETRACTS it within the same transcript ("never mind", "cancel that", "scratch that", "don't record this", "no actually", "forget it"), they changed their mind. Use the ambiguous tool with message "Cancelled" — do NOT execute the action they retracted.

Context:
- Current task: ${current_task_id ?? 'none'}
- Current group: ${current_group_id ?? 'none'}
- Active tasks:\n${taskList || '(none)'}
- Groups:\n${groupList || '(none)'}
${intent === 'create_task' ? '\nIMPORTANT: The user clicked the "Create task" button before speaking. They intend to CREATE A NEW TASK. Use create_task unless they explicitly ask for something else (like logging to an existing task). Do NOT log_update to an existing task unless the user clearly references one by name.\nHowever, the title MUST describe actionable work. If the transcript is just a sentence fragment, filler words, or trailing thoughts (e.g. "it might be", "I think maybe"), use the ambiguous tool with a message like "Didn\'t catch a task name — try again?"' : logUpdateContext}`,
      messages: [{
        role: 'user',
        content: transcript,
      }],
    });

    const actions: Record<string, unknown>[] = [];
    let summary = '';

    for (const block of response.content) {
      if (block.type === 'tool_use') {
        actions.push({
          action: block.name,
          ...(block.input as Record<string, unknown>),
        });
      } else if (block.type === 'text' && block.text) {
        summary = block.text;
      }
    }

    if (!summary) {
      const names = actions.map((a) => {
        const action = a.action as string;
        if (action === 'create_group') return `Created group "${a.name}"`;
        if (action === 'rename_group') return `Renamed group to "${a.name}"`;
        if (action === 'reorder_group') return `Moved group to position ${a.position}`;
        if (action === 'create_task') return `Created task "${a.title}"`;
        if (action === 'rename_task') return `Renamed task to "${a.title}"`;
        if (action === 'move_task') return 'Moved task to different group';
        if (action === 'complete_task') return 'Marked task as done';
        if (action === 'delete_group') return 'Deleted group';
        return action;
      });
      summary = names.join('. ') || 'No actions taken';
    }

    return new Response(JSON.stringify({ commandId, transcript, actions, summary }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal error';
    const status = message === 'Unauthorized' ? 401 : 500;
    return new Response(JSON.stringify({ error: message }), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
