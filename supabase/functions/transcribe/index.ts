import { getCorsHeaders } from '../_shared/cors.ts';
import { getUser } from '../_shared/supabase.ts';
import { isCancelIntent } from '../_shared/cancel-detect.ts';
import { checkRateLimit, rateLimitResponse } from '../_shared/rate-limit.ts';
import { MAX_AUDIO_BASE64_LENGTH } from '../_shared/audio-limits.ts';
import OpenAI from 'npm:openai@4';
import Anthropic from 'npm:@anthropic-ai/sdk@0.39';
import { CLAUDE_MODEL } from '../_shared/model.ts';

// EdgeRuntime is a Deno Deploy / Supabase Edge Functions global — not in Deno's own
// type lib, so it's declared ambiently here for `deno check`.
declare const EdgeRuntime: { waitUntil: (promise: Promise<unknown>) => void } | undefined;

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { user, client } = await getUser(req);
    const { audio, mimeType, taskId } = await req.json();

    if (!audio || !taskId) {
      return new Response(JSON.stringify({ error: 'audio and taskId required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const rateLimit = await checkRateLimit(user.id, 'transcribe', 20);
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

    // Verify task ownership
    const { data: task } = await client.from('tasks').select('id, title').eq('id', taskId).single();
    if (!task) {
      return new Response(JSON.stringify({ error: 'Task not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Transcribe with Whisper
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

    // Save raw log entry
    const { data: logEntry } = await client
      .from('log_entries')
      .insert({ user_id: user.id, task_id: taskId, transcript })
      .select()
      .single();

    // Run Claude analysis in the background — the transcript is already returned to
    // the client below, this just enriches the log entry after the fact.
    const analyzeAsync = async () => {
      try {
        const { data: substeps } = await client
          .from('substeps')
          .select('id, text, completed')
          .eq('task_id', taskId)
          .order('sort_order', { ascending: true });

        const { data: recentLogs } = await client
          .from('log_entries')
          .select('cleaned_text, transcript')
          .eq('task_id', taskId)
          .order('created_at', { ascending: false })
          .limit(5);

        const { data: candidateTasks } = await client
          .from('tasks')
          .select('id, title')
          .is('ended_at', null)
          .neq('id', taskId)
          .order('created_at', { ascending: false })
          .limit(20);

        const substepList = (substeps ?? [])
          .map((s) => `- [${s.completed ? 'x' : ' '}] (id: ${s.id}) ${s.text}`)
          .join('\n');

        const recentLogList = (recentLogs ?? [])
          .map((l) => `- ${l.cleaned_text || l.transcript}`)
          .join('\n');

        const candidateList = (candidateTasks ?? [])
          .map((t) => `- (id: ${t.id}) ${t.title}`)
          .join('\n');

        const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY')! });
        const response = await anthropic.messages.create({
          model: CLAUDE_MODEL,
          max_tokens: 1024,
          system: `You are analyzing a voice-transcribed work log for a task-tracking app.

The user is currently viewing a specific task and just spoke about their work. Your job is to figure out:
- Whether they're actually talking about the current task or might be on the wrong one
- Which existing sub-steps they completed
- Any NEW things they said they finished that don't match existing sub-steps
- Any NEW things they said they still need to do

Return a JSON object with this exact shape:
{
  "discard": <boolean — true if this entry should NOT be saved>,
  "cleaned_text": "<concise past-tense changelog sentence, 1-2 sentences max>",
  "completed_substeps": [ { "id": "<existing_substep_id>", "confidence": <0-1> } ],
  "new_done_items": [ "<brief actionable past-tense item>" ],
  "new_todo_items": [ "<brief actionable future item>" ]
}

CRITICAL rules:
- "discard" should be true when:
  1. The transcript is genuinely unintelligible (garbled, background noise, gibberish)
  2. The user RETRACTED or CANCELLED what they said within the transcript itself — phrases like "never mind", "cancel that", "scratch that", "don't record this", "no wait, forget that", "actually no", etc. If they started describing work but then told you to cancel/ignore/discard it, set discard=true.
  If the user said coherent work content and did NOT retract it, set discard=false.
- Keep item titles short (under 8 words), capitalize first letter.
- cleaned_text should be a proper sentence.
- Return ONLY valid JSON.`,
          messages: [{
            role: 'user',
            content: `Current task: ${task.title}

Sub-steps:
${substepList || '(none)'}

Recent logs:
${recentLogList || '(none)'}

New transcript:
"${transcript}"`,
          }],
        });

        const text = response.content[0].type === 'text' ? response.content[0].text : '';
        let parsed: Record<string, unknown>;
        try { parsed = JSON.parse(text); } catch { parsed = {}; }

        if (parsed.discard === true) {
          await client.from('log_entries').delete().eq('id', logEntry!.id);
          return;
        }

        const cleanedText = typeof parsed.cleaned_text === 'string' ? parsed.cleaned_text : transcript;

        // Update log entry with cleaned text
        await client.from('log_entries').update({ cleaned_text: cleanedText }).eq('id', logEntry!.id);

        // Mark completed substeps
        const completedSubsteps = Array.isArray(parsed.completed_substeps) ? parsed.completed_substeps : [];
        for (const cs of completedSubsteps) {
          const item = cs as { id?: string; confidence?: number };
          if (typeof item.id === 'string' && typeof item.confidence === 'number' && item.confidence >= 0.85) {
            await client
              .from('substeps')
              .update({ completed: true, completed_at: new Date().toISOString() })
              .eq('id', item.id)
              .eq('task_id', taskId)
              .eq('completed', false);
          }
        }

        // Insert new done/todo items as substeps
        const maxOrderRes = await client
          .from('substeps')
          .select('sort_order')
          .eq('task_id', taskId)
          .order('sort_order', { ascending: false })
          .limit(1);
        let nextOrder = ((maxOrderRes.data?.[0]?.sort_order) ?? 0) + 1000;

        const newDone = Array.isArray(parsed.new_done_items) ? parsed.new_done_items.filter((s: unknown) => typeof s === 'string').slice(0, 10) : [];
        for (const title of newDone) {
          const now = new Date().toISOString();
          await client.from('substeps').insert({ user_id: user.id, task_id: taskId, text: (title as string).slice(0, 200), completed: true, completed_at: now, sort_order: nextOrder });
          nextOrder += 1000;
        }

        const newTodo = Array.isArray(parsed.new_todo_items) ? parsed.new_todo_items.filter((s: unknown) => typeof s === 'string').slice(0, 10) : [];
        for (const title of newTodo) {
          await client.from('substeps').insert({ user_id: user.id, task_id: taskId, text: (title as string).slice(0, 200), completed: false, sort_order: nextOrder });
          nextOrder += 1000;
        }
      } catch (err) {
        console.error('Claude analysis failed:', err);
      }
    };

    // analyzeAsync() catches all its own errors internally and never rejects, so it's
    // always safe to fire without awaiting. waitUntil keeps the isolate alive until it
    // finishes even though the response below has already gone out; without it (or on
    // a runtime where it's unavailable) the isolate could be recycled mid-flight, so
    // fall back to awaiting rather than firing an unsupervised floating promise.
    const analysis = analyzeAsync();
    if (typeof EdgeRuntime !== 'undefined' && typeof EdgeRuntime.waitUntil === 'function') {
      EdgeRuntime.waitUntil(analysis);
    } else {
      await analysis;
    }

    return new Response(JSON.stringify({ transcript, logEntry }), {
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
