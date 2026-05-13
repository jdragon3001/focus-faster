-- Mark contact@example.com as superadmin via app_metadata.
-- app_metadata is server-side only (not client-writable) and included in the JWT,
-- so RLS policies can check it without a DB query:
--   (auth.jwt() -> 'app_metadata' ->> 'is_superadmin')::boolean = true
-- NOTE: The user must sign out and back in (or call refreshSession())
-- for the claim to appear in their JWT.

UPDATE auth.users
SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"is_superadmin": true}'::jsonb
WHERE email = 'contact@example.com';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM auth.users
    WHERE email = 'contact@example.com'
      AND (raw_app_meta_data ->> 'is_superadmin')::boolean = true
  ) THEN
    RAISE WARNING 'Superadmin seed skipped: contact@example.com not found in auth.users';
  END IF;
END $$;
