import { corsHeaders } from '../_shared/cors.ts';
import { getUser } from '../_shared/supabase.ts';
import OpenAI from 'npm:openai@4';
import Anthropic from 'npm:@anthropic-ai/sdk@0.39';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { client } = await getUser(req);
    const { audio, mimeType, current_task_id, current_group_id } = await req.json();

    if (!audio) {
      return new Response(JSON.stringify({ error: 'audio required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const audioBuffer = Uint8Array.from(atob(audio), (c) => c.charCodeAt(0));

    // Transcribe
    const ext = mimeType?.includes('mp4') ? 'mp4' : 'webm';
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

    // Get context
    const { data: activeTasks } = await client
      .from('tasks')
      .select('id, title, group_id')
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(20);

    const { data: groups } = await client.from('groups').select('id, name');

    const taskList = (activeTasks ?? []).map((t) => `- (id: ${t.id}) ${t.title}`).join('\n');
    const groupList = (groups ?? []).map((g) => `- (id: ${g.id}) ${g.name}`).join('\n');

    const commandId = crypto.randomUUID();

    const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY')! });
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 512,
      system: `You are a voice command interpreter for a task-tracking app. The user spoke a command.

Possible actions:
- complete_task: Mark a task as done
- create_task: Create a new task
- switch_task: Set a task as the current focus
- none: Not a recognized command

Return JSON:
{
  "action": "<action_type>",
  "task_id": "<id if applicable>",
  "title": "<title for create_task>",
  "group_id": "<group_id for create_task>",
  "summary": "<brief description of what was done>"
}

Return ONLY valid JSON.`,
      messages: [{
        role: 'user',
        content: `Current task ID: ${current_task_id ?? 'none'}
Current group ID: ${current_group_id ?? 'none'}

Active tasks:
${taskList || '(none)'}

Groups:
${groupList || '(none)'}

Voice command:
"${transcript}"`,
      }],
    });

    const text = response.content[0].type === 'text' ? response.content[0].text : '';
    let parsed: Record<string, unknown>;
    try { parsed = JSON.parse(text); } catch { parsed = { action: 'none', summary: 'Could not understand command' }; }

    const summary = typeof parsed.summary === 'string' ? parsed.summary : 'Command processed';

    return new Response(JSON.stringify({ commandId, transcript, ...parsed, summary }), {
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
