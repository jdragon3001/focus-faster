-- Harden data integrity ahead of App Store / production launch.
--
-- 1. Stop group deletion from silently destroying tasks and voice transcripts.
-- 2. Make RLS INSERT/UPDATE verify parent ownership, not just user_id.
-- 3. Add composite indexes matching the actual list queries.
-- 4. Enforce exactly one default group per user (client code already assumes it).

-- =============================================================================
-- 1. GROUP DELETE MUST NOT CASCADE INTO TASKS
-- =============================================================================
-- tasks.group_id was ON DELETE CASCADE, so deleting a group destroyed every task
-- in it, and (via tasks' own cascades) every substep and log_entry -- i.e. the
-- user's irreplaceable voice transcripts. Web and Electron reassign tasks to the
-- default group first; iOS did not, making one tap unrecoverable data loss.
--
-- NO ACTION (not RESTRICT) is deliberate: NO ACTION defers the check to the end
-- of the statement, so deleting an auth.users row -- which cascades to groups and
-- tasks simultaneously -- still succeeds (required for account deletion).
-- RESTRICT is checked immediately and would abort that cascade.
-- A bare `DELETE FROM groups` that would orphan tasks still fails loudly.

-- Drop by lookup rather than by assumed name: if the existing constraint were
-- named anything other than tasks_group_id_fkey, a DROP IF EXISTS on that name
-- would silently no-op and we would end up with two foreign keys on the column.
DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  FOR v_constraint_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel        ON rel.oid = con.conrelid
    JOIN pg_namespace nsp    ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'tasks'
      AND con.contype = 'f'
      AND con.conkey = ARRAY[
        (SELECT attnum FROM pg_attribute
         WHERE attrelid = rel.oid AND attname = 'group_id')
      ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE public.tasks DROP CONSTRAINT %I', v_constraint_name);
  END LOOP;
END $$;

ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_group_id_fkey
  FOREIGN KEY (group_id) REFERENCES public.groups(id) ON DELETE NO ACTION;

-- Atomic "reassign tasks to the default group, then delete the group".
-- Previously each client open-coded this: web did two non-atomic round trips
-- (and never checked the reassign for an error), iOS skipped the reassign
-- entirely. SECURITY INVOKER so RLS still applies -- a caller can only touch
-- their own rows, and the function cannot be used to reach another user's data.
CREATE OR REPLACE FUNCTION public.delete_group_reassigning_tasks(p_group_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_default_id UUID;
  v_is_default BOOLEAN;
BEGIN
  -- RLS scopes this SELECT to the caller, so "not found" also covers "belongs to
  -- someone else". Without this the function would report success while deleting
  -- nothing.
  SELECT is_default INTO v_is_default FROM public.groups WHERE id = p_group_id;

  IF v_is_default IS NULL THEN
    RAISE EXCEPTION 'Group not found';
  END IF;

  IF v_is_default THEN
    RAISE EXCEPTION 'Cannot delete the default group';
  END IF;

  SELECT id INTO v_default_id
  FROM public.groups
  WHERE user_id = (SELECT auth.uid()) AND is_default;

  IF v_default_id IS NULL THEN
    RAISE EXCEPTION 'No default group found';
  END IF;

  UPDATE public.tasks SET group_id = v_default_id WHERE group_id = p_group_id;
  DELETE FROM public.groups WHERE id = p_group_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_group_reassigning_tasks(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_group_reassigning_tasks(UUID) TO authenticated;

-- =============================================================================
-- 2. RLS: VERIFY PARENT OWNERSHIP, NOT JUST user_id
-- =============================================================================
-- The original policies only checked `user_id = auth.uid()`. The FK checks that
-- the parent row exists, never that the caller owns it -- so a crafted request
-- could attach the caller's own substeps/log_entries to another user's task, or
-- file a task under another user's group.

-- Tasks: group_id must belong to the caller.
DROP POLICY IF EXISTS "Users can create own tasks" ON public.tasks;
CREATE POLICY "Users can create own tasks"
  ON public.tasks FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = group_id AND g.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Users can update own tasks" ON public.tasks;
CREATE POLICY "Users can update own tasks"
  ON public.tasks FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = group_id AND g.user_id = (SELECT auth.uid())
    )
  );

-- Substeps: task_id must belong to the caller.
DROP POLICY IF EXISTS "Users can create own substeps" ON public.substeps;
CREATE POLICY "Users can create own substeps"
  ON public.substeps FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = task_id AND t.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Users can update own substeps" ON public.substeps;
CREATE POLICY "Users can update own substeps"
  ON public.substeps FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = task_id AND t.user_id = (SELECT auth.uid())
    )
  );

-- Log entries: task_id must belong to the caller.
DROP POLICY IF EXISTS "Users can create own log entries" ON public.log_entries;
CREATE POLICY "Users can create own log entries"
  ON public.log_entries FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = task_id AND t.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Users can update own log entries" ON public.log_entries;
CREATE POLICY "Users can update own log entries"
  ON public.log_entries FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = task_id AND t.user_id = (SELECT auth.uid())
    )
  );

-- =============================================================================
-- 3. COMPOSITE INDEXES MATCHING THE REAL LIST QUERIES
-- =============================================================================
-- Every client reads `WHERE task_id = $1 ORDER BY created_at` (log entries) and
-- `WHERE task_id = $1 ORDER BY sort_order` (substeps). Single-column task_id
-- indexes force a separate sort step. log_entries grows one row per voice note,
-- forever, so it is the one table where this compounds.

CREATE INDEX IF NOT EXISTS idx_log_entries_task_id_created_at
  ON public.log_entries (task_id, created_at);

CREATE INDEX IF NOT EXISTS idx_substeps_task_id_sort_order
  ON public.substeps (task_id, sort_order);

DROP INDEX IF EXISTS idx_log_entries_task_id;
DROP INDEX IF EXISTS idx_substeps_task_id;

-- =============================================================================
-- 4. EXACTLY ONE DEFAULT GROUP PER USER
-- =============================================================================
-- Web, iOS and Electron all resolve the default group with a `find first` and
-- treat the result as singular. Nothing stopped a second default row existing,
-- which would make that resolution non-deterministic.

-- Demote any extra defaults (keep the oldest) so the unique index can be built.
UPDATE public.groups g
SET is_default = false
WHERE g.is_default
  AND g.id <> (
    SELECT g2.id FROM public.groups g2
    WHERE g2.user_id = g.user_id AND g2.is_default
    ORDER BY g2.created_at, g2.id
    LIMIT 1
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_groups_one_default_per_user
  ON public.groups (user_id) WHERE is_default;

-- =============================================================================
-- 5. RATE LIMITING FOR THE AI EDGE FUNCTIONS
-- =============================================================================
-- transcribe / new-task / voice-command / report-summary each call Whisper
-- and/or Claude on every invocation with no throttle, so any signed-up user
-- could loop them against our OpenAI/Anthropic bill. Backs the sliding-window
-- limiter in supabase/functions/_shared/rate-limit.ts. One row per accepted
-- request; only ever touched by the service-role client.

CREATE TABLE IF NOT EXISTS public.rate_limit_events (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  fn_name     TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Matches the (user_id, fn_name, created_at >= window_start) lookup the limiter
-- runs on every request.
CREATE INDEX IF NOT EXISTS idx_rate_limit_events_user_fn_created
  ON public.rate_limit_events (user_id, fn_name, created_at);

ALTER TABLE public.rate_limit_events ENABLE ROW LEVEL SECURITY;
-- Deliberately no policies: service_role bypasses RLS, everyone else is denied.

REVOKE ALL ON public.rate_limit_events FROM anon, authenticated;
