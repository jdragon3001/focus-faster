import { getCorsHeaders } from '../_shared/cors.ts';
import { getUser } from '../_shared/supabase.ts';
import { isCancelIntent } from '../_shared/cancel-detect.ts';
import { checkRateLimit, rateLimitResponse } from '../_shared/rate-limit.ts';
import { MAX_AUDIO_BASE64_LENGTH } from '../_shared/audio-limits.ts';
import OpenAI from 'npm:openai@4';
import Anthropic from 'npm:@anthropic-ai/sdk@0.39';
import { CLAUDE_MODEL } from '../_shared/model.ts';

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req.headers.get('origin'));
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

    const rateLimit = await checkRateLimit(user.id, 'new-task', 20);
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

    if (isCancelIntent(transcript)) {
      return new Response(JSON.stringify({ cancelled: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Get existing tasks for duplicate detection
    const { data: existingTasks } = await client
      .from('tasks')
      .select('id, title')
      .is('ended_at', null)
      .order('created_at', { ascending: false })
      .limit(20);

    const existingList = (existingTasks ?? []).map((t) => `- (id: ${t.id}) ${t.title}`).join('\n');

    // Parse with Claude
    const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY')! });
    const response = await anthropic.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 512,
      system: `You are parsing a voice transcript where someone describes a new task.

Return JSON with:
1. "discard": true if:
   - The transcript does NOT describe actionable work (garbled nonsense, sentence fragments like "it might be" or "I think maybe", filler words, conversational asides)
   - The user RETRACTED what they said — they started describing a task but then said "never mind", "cancel that", "scratch that", "don't record this", "no wait", "actually no", "forget it", etc. They changed their mind — discard it.
   A valid task must describe a specific activity or deliverable. Err on the side of discarding when unsure.
2. "title": A concise task title (2-6 words) in Title Case. Must describe an action or deliverable, not a sentence fragment. (Ignored if discard is true.)
3. "substeps": Array of sub-steps explicitly mentioned. Brief, under 10 words each. Max 5.
4. "possible_duplicate_of": If an existing task clearly matches, return { "id": "<id>", "confidence": <0-1> }. Otherwise null.

The title must make sense as a standalone task name on a to-do list. If you wouldn't write it on a sticky note as a real task, set discard=true.

Return ONLY valid JSON.`,
      messages: [{
        role: 'user',
        content: `Existing active tasks:\n${existingList || '(none)'}\n\nNew transcript:\n"${transcript}"`,
      }],
    });

    const text = response.content[0].type === 'text' ? response.content[0].text : '';
    let parsed: Record<string, unknown>;
    try { parsed = JSON.parse(text); } catch { parsed = {}; }

    if (parsed.discard === true) {
      return new Response(JSON.stringify({ error: "Couldn't make out a task from that recording. Try again?" }), {
        status: 422,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const title = typeof parsed.title === 'string' ? parsed.title : transcript.slice(0, 80);
    const substepTexts: string[] = Array.isArray(parsed.substeps)
      ? parsed.substeps.filter((s: unknown): s is string => typeof s === 'string').slice(0, 5)
      : [];

    // Resolve group — never trust a client-supplied group_id without confirming it's
    // actually the caller's; fall back to their default group otherwise.
    let resolvedGroupId = group_id;
    if (resolvedGroupId) {
      const { data: ownedGroup } = await client
        .from('groups')
        .select('id')
        .eq('id', resolvedGroupId)
        .eq('user_id', user.id)
        .maybeSingle();
      resolvedGroupId = ownedGroup?.id;
    }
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
