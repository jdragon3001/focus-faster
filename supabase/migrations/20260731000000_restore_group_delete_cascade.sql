-- Restore the intended behaviour: deleting a group deletes everything in it.
--
-- 20260725000000_harden_data_integrity.sql changed tasks.group_id from
-- ON DELETE CASCADE to ON DELETE NO ACTION and added a
-- delete_group_reassigning_tasks() RPC, on the assumption that cascading into a
-- user's voice transcripts was an accident. It was not — deleting a group is
-- meant to delete its tasks, sub-steps and log entries. iOS already behaved this
-- way; web and Electron were the inconsistent ones.
--
-- This reverts ONLY that part. The other sections of that migration (RLS parent
-- ownership checks, composite indexes, one-default-group-per-user, and the
-- rate_limit_events table the Edge Functions depend on) are unrelated to group
-- deletion and deliberately stay in place.
--
-- Deletion is irreversible and takes voice recordings with it, so each client
-- confirms first and states the exact number of tasks and log entries at risk.

-- Drop by lookup rather than by assumed name: a DROP ... IF EXISTS against the
-- wrong name silently no-ops and would leave two foreign keys on the column.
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
  FOREIGN KEY (group_id) REFERENCES public.groups(id) ON DELETE CASCADE;

-- No longer used by any client: every surface now issues a plain group DELETE
-- and lets the cascade above do the work.
DROP FUNCTION IF EXISTS public.delete_group_reassigning_tasks(UUID);
