import { corsHeaders } from '../_shared/cors.ts';
import { getUser } from '../_shared/supabase.ts';
import OpenAI from 'npm:openai@4';
import Anthropic from 'npm:@anthropic-ai/sdk@0.39';

const tools: Anthropic.Messages.Tool[] = [
  {
    name: 'create_task',
    description: 'Create a new task. Use when the user wants to add a task or todo item.',
    input_schema: {
      type: 'object' as const,
      properties: {
        title: { type: 'string', description: 'Short task title (2-8 words)' },
        group_id: { type: 'string', description: 'ID of the group to put it in. Omit to use default.' },
      },
      required: ['title'],
    },
  },
  {
    name: 'complete_task',
    description: 'Mark a task as done/completed.',
    input_schema: {
      type: 'object' as const,
      properties: {
        task_id: { type: 'string', description: 'ID of the task to complete' },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'switch_task',
    description: 'Switch focus to a different task.',
    input_schema: {
      type: 'object' as const,
      properties: {
        task_id: { type: 'string', description: 'ID of the task to focus on' },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'create_group',
    description: 'Create a new task group or project category.',
    input_schema: {
      type: 'object' as const,
      properties: {
        name: { type: 'string', description: 'Name of the group' },
        color: { type: 'string', description: 'Optional hex color like #ff6b6b' },
      },
      required: ['name'],
    },
  },
  {
    name: 'rename_group',
    description: 'Rename an existing task group.',
    input_schema: {
      type: 'object' as const,
      properties: {
        group_id: { type: 'string', description: 'ID of the group to rename' },
        name: { type: 'string', description: 'New name for the group' },
      },
      required: ['group_id', 'name'],
    },
  },
  {
    name: 'reorder_group',
    description: 'Move a task group to a different position in the list.',
    input_schema: {
      type: 'object' as const,
      properties: {
        group_id: { type: 'string', description: 'ID of the group to move' },
        position: { type: 'number', description: 'New position (1-based). 1 = first, 2 = second, etc.' },
      },
      required: ['group_id', 'position'],
    },
  },
  {
    name: 'delete_group',
    description: 'Delete a task group.',
    input_schema: {
      type: 'object' as const,
      properties: {
        group_id: { type: 'string', description: 'ID of the group to delete' },
      },
      required: ['group_id'],
    },
  },
];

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
      max_tokens: 1024,
      tools,
      system: `You interpret voice commands for a task-tracking app. The user's speech has been transcribed — interpret it generously even if there are transcription errors, filler words, or unusual phrasing. When someone spells something out letter by letter, combine the letters into the word.

Use the provided tools to execute what the user asked for. You can call multiple tools if the user requested multiple things. Always try to fulfill the request.

Context:
- Current task: ${current_task_id ?? 'none'}
- Current group: ${current_group_id ?? 'none'}
- Active tasks:\n${taskList || '(none)'}
- Groups:\n${groupList || '(none)'}`,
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
        if (action === 'complete_task') return 'Marked task as done';
        if (action === 'switch_task') return 'Switched task';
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
