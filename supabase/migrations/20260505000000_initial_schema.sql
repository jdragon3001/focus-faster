-- Focus: Initial Supabase Schema
-- Migrated from SQLite server schema (server/src/db/schema.ts)
--
-- Key changes from SQLite:
--   TEXT UUIDs        → UUID with gen_random_uuid() default
--   INTEGER 0/1      → BOOLEAN
--   TEXT timestamps   → TIMESTAMPTZ with now() default
--   "order" (reserved)→ sort_order
--   COLLATE NOCASE   → handled by Supabase Auth (citext not needed)
--   users table       → auth.users (Supabase Auth)
--   refresh_tokens    → Supabase Auth sessions
--   user_id denormalized onto ALL tables for fast RLS

-- =============================================================================
-- EXTENSIONS
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pg_cron" WITH SCHEMA "pg_catalog";

-- =============================================================================
-- TABLES
-- =============================================================================

-- Groups: task categories/projects
CREATE TABLE IF NOT EXISTS public.groups (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  color       TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_default  BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Tasks: the core work items
CREATE TABLE IF NOT EXISTS public.tasks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  group_id    UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  description TEXT,
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at    TIMESTAMPTZ
);

-- Substeps: checklist items within a task
CREATE TABLE IF NOT EXISTS public.substeps (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id       UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  text          TEXT NOT NULL,
  completed     BOOLEAN NOT NULL DEFAULT false,
  completed_at  TIMESTAMPTZ,
  sort_order    INTEGER NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Sessions: work sessions on a task (presence-based)
CREATE TABLE IF NOT EXISTS public.sessions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id           UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  started_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at          TIMESTAMPTZ,
  last_heartbeat_at TIMESTAMPTZ,
  summary           TEXT
);

-- Log entries: voice-transcribed work updates
CREATE TABLE IF NOT EXISTS public.log_entries (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id       UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  session_id    UUID NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
  transcript    TEXT NOT NULL,
  cleaned_text  TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- User settings: JSON blob per user
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id   UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  settings  JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- =============================================================================
-- INDEXES
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_groups_user_id ON public.groups (user_id);

CREATE INDEX IF NOT EXISTS idx_tasks_user_id ON public.tasks (user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_group_id ON public.tasks (group_id);
CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON public.tasks (user_id, status);

CREATE INDEX IF NOT EXISTS idx_substeps_user_id ON public.substeps (user_id);
CREATE INDEX IF NOT EXISTS idx_substeps_task_id ON public.substeps (task_id);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON public.sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_task_id ON public.sessions (task_id);
CREATE INDEX IF NOT EXISTS idx_sessions_open ON public.sessions (user_id, task_id)
  WHERE ended_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_log_entries_user_id ON public.log_entries (user_id);
CREATE INDEX IF NOT EXISTS idx_log_entries_task_id ON public.log_entries (task_id);
CREATE INDEX IF NOT EXISTS idx_log_entries_session_id ON public.log_entries (session_id);

-- =============================================================================
-- ROW LEVEL SECURITY
-- =============================================================================

-- Enable RLS on all tables
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.substeps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.log_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

-- Pattern: direct user_id = auth.uid() check on every table.
-- (SELECT auth.uid()) wrapped in subquery for Postgres initPlan optimization —
-- evaluates once per query instead of once per row.

-- Groups
CREATE POLICY "Users can view own groups"
  ON public.groups FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can create own groups"
  ON public.groups FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can update own groups"
  ON public.groups FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can delete own groups"
  ON public.groups FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- Tasks
CREATE POLICY "Users can view own tasks"
  ON public.tasks FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can create own tasks"
  ON public.tasks FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can update own tasks"
  ON public.tasks FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can delete own tasks"
  ON public.tasks FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- Substeps
CREATE POLICY "Users can view own substeps"
  ON public.substeps FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can create own substeps"
  ON public.substeps FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can update own substeps"
  ON public.substeps FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can delete own substeps"
  ON public.substeps FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- Sessions
CREATE POLICY "Users can view own sessions"
  ON public.sessions FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can create own sessions"
  ON public.sessions FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can update own sessions"
  ON public.sessions FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can delete own sessions"
  ON public.sessions FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- Log entries
CREATE POLICY "Users can view own log entries"
  ON public.log_entries FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can create own log entries"
  ON public.log_entries FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can update own log entries"
  ON public.log_entries FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can delete own log entries"
  ON public.log_entries FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- User settings
CREATE POLICY "Users can view own settings"
  ON public.user_settings FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can upsert own settings"
  ON public.user_settings FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can update own settings"
  ON public.user_settings FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- =============================================================================
-- REVOKE ANON ACCESS
-- =============================================================================
-- This app has no anonymous/public data. Lock down the anon role entirely.

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;

-- =============================================================================
-- HELPER FUNCTION: Create default group on user signup
-- =============================================================================
-- Triggered by Supabase Auth when a new user registers.
-- Creates a "General" default group so the user always has one.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.groups (user_id, name, sort_order, is_default, created_at)
  VALUES (NEW.id, 'General', 0, true, now());

  INSERT INTO public.user_settings (user_id, settings)
  VALUES (NEW.id, '{}'::jsonb);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- =============================================================================
-- STORAGE: App releases bucket
-- =============================================================================
-- Public read for downloads, only service_role can upload.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'app-releases',
  'app-releases',
  true,
  524288000,
  ARRAY['application/octet-stream', 'application/x-apple-diskimage', 'application/zip', 'application/x-msdownload']
)
ON CONFLICT (id) DO NOTHING;

-- Anyone can download releases (public bucket handles GET automatically).
-- No INSERT/UPDATE/DELETE policies = only service_role can upload.

-- =============================================================================
-- SCHEDULED JOB: Session sweeper
-- =============================================================================
-- Close sessions that haven't had a heartbeat in 60 seconds.
-- Runs every minute via pg_cron. Uses service_role context (bypasses RLS).

SELECT cron.schedule(
  'sweep-idle-sessions',
  '* * * * *',
  $$
    UPDATE public.sessions
    SET ended_at = COALESCE(last_heartbeat_at, started_at)
    WHERE ended_at IS NULL
      AND (
        last_heartbeat_at IS NULL
        OR last_heartbeat_at < now() - interval '60 seconds'
      )
  $$
);
