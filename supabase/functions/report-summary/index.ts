import { getCorsHeaders } from '../_shared/cors.ts';
import { getUser } from '../_shared/supabase.ts';
import { checkRateLimit, rateLimitResponse } from '../_shared/rate-limit.ts';
import Anthropic from 'npm:@anthropic-ai/sdk@0.39';
import { CLAUDE_MODEL } from '../_shared/model.ts';

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { user, client } = await getUser(req);

    const rateLimit = await checkRateLimit(user.id, 'report-summary', 10);
    if (!rateLimit.allowed) return rateLimitResponse(req, rateLimit.retryAfter);

    const { start_date, end_date, group_id } = await req.json();

    let taskQuery = client
      .from('tasks')
      .select('id, title, description, group_id, ended_at')
      .not('ended_at', 'is', null)
      .gte('ended_at', start_date)
      .lt('ended_at', end_date);

    if (group_id) taskQuery = taskQuery.eq('group_id', group_id);
    const { data: tasks } = await taskQuery;

    if (!tasks || tasks.length === 0) {
      return new Response(JSON.stringify({ summary: null }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: groups } = await client.from('groups').select('id, name');
    const groupMap = new Map((groups ?? []).map((g) => [g.id, g.name]));

    const taskIds = tasks.map((t) => t.id);
    const { data: logEntries } = await client
      .from('log_entries')
      .select('task_id, cleaned_text, transcript')
      .in('task_id', taskIds)
      .gte('created_at', start_date)
      .lt('created_at', end_date);

    const logsByTask = new Map<string, string[]>();
    for (const le of logEntries ?? []) {
      const list = logsByTask.get(le.task_id) ?? [];
      list.push(le.cleaned_text || le.transcript);
      logsByTask.set(le.task_id, list);
    }

    const groupSections = new Map<string, string[]>();
    for (const task of tasks) {
      const gName = groupMap.get(task.group_id) ?? 'Unknown';
      const lines = groupSections.get(gName) ?? [];
      const desc = task.description ? ` — ${task.description}` : '';
      const logs = logsByTask.get(task.id);
      const logLine = logs?.length ? `\n    Logs: ${logs.join('; ')}` : '';
      lines.push(`  - ${task.title}${desc}${logLine}`);
      groupSections.set(gName, lines);
    }

    const prompt = Array.from(groupSections.entries())
      .map(([name, lines]) => `${name}:\n${lines.join('\n')}`)
      .join('\n\n');

    const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY')! });
    const response = await anthropic.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 512,
      system: 'Summarize what was accomplished during this work period. Be concise and specific — focus on outcomes, not process. 2-4 sentences max. No headers, bullet points, or labels. Just clean prose.',
      messages: [{
        role: 'user',
        content: `Period: ${start_date} to ${end_date}\n\nCompleted work:\n${prompt}`,
      }],
    });

    const text = response.content[0].type === 'text' ? response.content[0].text : '';

    return new Response(JSON.stringify({ summary: text.trim() || null }), {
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
