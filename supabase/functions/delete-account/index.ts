import { getCorsHeaders } from '../_shared/cors.ts';
import { getUser, createServiceClient } from '../_shared/supabase.ts';

// App Store Guideline 5.1.1(v): in-app account deletion. Only ever deletes the
// caller's own account — the id comes from their verified JWT (getUser), never
// from the request body.
Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { user } = await getUser(req);
    const service = createServiceClient();

    // Explicit FK-safe order (children before parents) via the service client, scoped
    // by user_id on every call — do not rely on cascade ordering. Each delete is a
    // no-op if already gone, so a retry after a partial failure just finishes the job.
    const { error: logEntriesError } = await service.from('log_entries').delete().eq('user_id', user.id);
    if (logEntriesError) throw logEntriesError;

    const { error: substepsError } = await service.from('substeps').delete().eq('user_id', user.id);
    if (substepsError) throw substepsError;

    const { error: tasksError } = await service.from('tasks').delete().eq('user_id', user.id);
    if (tasksError) throw tasksError;

    const { error: groupsError } = await service.from('groups').delete().eq('user_id', user.id);
    if (groupsError) throw groupsError;

    const { error: settingsError } = await service.from('user_settings').delete().eq('user_id', user.id);
    if (settingsError) throw settingsError;

    const { error: authError } = await service.auth.admin.deleteUser(user.id);
    if (authError) throw authError;

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal error';
    const status = message === 'Unauthorized' ? 401 : 500;
    console.error('delete-account failed:', err);
    return new Response(JSON.stringify({ success: false, error: message }), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
