-- Remove sessions table and simplify task model.
-- Tasks no longer have a status column; completion is determined by ended_at IS NOT NULL.
-- Log entries no longer reference sessions. 

-- =============================================================================
-- 1. REMOVE SESSION REFERENCES FROM LOG ENTRIES
-- =============================================================================

-- Drop the FK constraint (name from initial migration)
ALTER TABLE public.log_entries DROP CONSTRAINT IF EXISTS log_entries_session_id_fkey;

-- Drop index on session_id
DROP INDEX IF EXISTS idx_log_entries_session_id;

-- Drop the session_id column
ALTER TABLE public.log_entries DROP COLUMN IF EXISTS session_id;

-- =============================================================================
-- 2. REMOVE SESSIONS FROM REALTIME
-- =============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'sessions'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.sessions;
  END IF;
END $$;

-- =============================================================================
-- 3. REMOVE SESSION RLS POLICIES
-- =============================================================================
-- DROP POLICY IF EXISTS only guards against missing policies, not missing tables.
-- On re-run after the table is already dropped, we must check the table exists first.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'sessions'
  ) THEN
    DROP POLICY IF EXISTS "Users can view own sessions"   ON public.sessions;
    DROP POLICY IF EXISTS "Users can create own sessions" ON public.sessions;
    DROP POLICY IF EXISTS "Users can update own sessions" ON public.sessions;
    DROP POLICY IF EXISTS "Users can delete own sessions" ON public.sessions;
  END IF;
END $$;

-- =============================================================================
-- 4. REMOVE SESSION SWEEP CRON JOB
-- =============================================================================
-- cron.unschedule has no IF EXISTS variant; guard against re-run.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sweep-idle-sessions') THEN
    PERFORM cron.unschedule('sweep-idle-sessions');
  END IF;
END $$;

-- =============================================================================
-- 5. DROP SESSIONS TABLE
-- =============================================================================
-- CASCADE automatically drops triggers, indexes, and remaining FKs on the table.
-- No need for explicit trigger/index drops (they would fail on re-run if table is gone).

DROP TABLE IF EXISTS public.sessions CASCADE;

-- =============================================================================
-- 6. SIMPLIFY TASK STATUS: drop status column, rely on ended_at
-- =============================================================================

-- Drop the status-based index
DROP INDEX IF EXISTS idx_tasks_user_status;

-- Drop the status column (inline CHECK constraint is dropped automatically)
ALTER TABLE public.tasks DROP COLUMN IF EXISTS status;

-- Add index for filtering incomplete vs completed tasks
CREATE INDEX IF NOT EXISTS idx_tasks_user_completed
  ON public.tasks (user_id, ended_at);
