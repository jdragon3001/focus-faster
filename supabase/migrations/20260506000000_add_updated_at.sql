-- Add updated_at to all data tables for sync tracking
ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.substeps ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.sessions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.log_entries ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Auto-set updated_at on UPDATE
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_updated_at ON public.groups;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.groups FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.tasks;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.substeps;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.substeps FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.sessions;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.sessions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.log_entries;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.log_entries FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Indexes for efficient sync queries (pull rows changed since timestamp)
CREATE INDEX IF NOT EXISTS idx_groups_updated_at ON public.groups (updated_at);
CREATE INDEX IF NOT EXISTS idx_tasks_updated_at ON public.tasks (updated_at);
CREATE INDEX IF NOT EXISTS idx_substeps_updated_at ON public.substeps (updated_at);
CREATE INDEX IF NOT EXISTS idx_sessions_updated_at ON public.sessions (updated_at);
CREATE INDEX IF NOT EXISTS idx_log_entries_updated_at ON public.log_entries (updated_at);
