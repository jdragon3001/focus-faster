import { corsHeaders } from '../_shared/cors.ts';
import { getUser } from '../_shared/supabase.ts';
import OpenAI from 'npm:openai@4';
import Anthropic from 'npm:@anthropic-ai/sdk@0.39';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { user, client } = await getUser(req);
    const { audio, mimeType, group_id } = await req.json();

    if (!audio) {
      return new Response(JSON.stringify({ error: 'audio required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const audioBuffer = Uint8Array.from(atob(audio), (c) => c.charCodeAt(0));

    // Transcribe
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

    // Get existing tasks for duplicate detection
    const { data: existingTasks } = await client
      .from('tasks')
      .select('id, title')
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(20);

    const existingList = (existingTasks ?? []).map((t) => `- (id: ${t.id}) ${t.title}`).join('\n');

    // Parse with Claude
    const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY')! });
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 512,
      system: `You are parsing a voice transcript where someone describes a new task.

Return JSON with:
1. "title": A concise task title (2-6 words) in Title Case.
2. "substeps": Array of sub-steps explicitly mentioned. Brief, under 10 words each. Max 5.
3. "possible_duplicate_of": If an existing task clearly matches, return { "id": "<id>", "confidence": <0-1> }. Otherwise null.

Return ONLY valid JSON.`,
      messages: [{
        role: 'user',
        content: `Existing active tasks:\n${existingList || '(none)'}\n\nNew transcript:\n"${transcript}"`,
      }],
    });

    const text = response.content[0].type === 'text' ? response.content[0].text : '';
    let parsed: Record<string, unknown>;
    try { parsed = JSON.parse(text); } catch { parsed = {}; }

    const title = typeof parsed.title === 'string' ? parsed.title : transcript.slice(0, 80);
    const substepTexts: string[] = Array.isArray(parsed.substeps)
      ? parsed.substeps.filter((s: unknown): s is string => typeof s === 'string').slice(0, 5)
      : [];

    // Resolve group
    let resolvedGroupId = group_id;
    if (!resolvedGroupId) {
      const { data: defaultGroup } = await client
        .from('groups')
        .select('id')
        .eq('is_default', true)
        .single();
      resolvedGroupId = defaultGroup?.id;
    }

    if (!resolvedGroupId) {
      return new Response(JSON.stringify({ error: 'No default group' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Create task
    const { data: task } = await client
      .from('tasks')
      .insert({ user_id: user.id, group_id: resolvedGroupId, title })
      .select()
      .single();

    // Create session
    const now = new Date().toISOString();
    await client.from('sessions').insert({
      user_id: user.id,
      task_id: task!.id,
      started_at: now,
      last_heartbeat_at: now,
    });

    // Create substeps
    for (let i = 0; i < substepTexts.length; i++) {
      await client.from('substeps').insert({
        user_id: user.id,
        task_id: task!.id,
        text: substepTexts[i],
        sort_order: (i + 1) * 1000,
      });
    }

    return new Response(JSON.stringify({ task, transcript }), {
      status: 201,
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
