-- ============================================================
-- PILLAI UNIVERSITY PORTAL - SECURITY FIX
-- Only run the account_lockouts table (missing piece)
-- ============================================================

-- The 'accreditation' schema already exists in your database
-- The 'users' table already exists
-- You just need this one missing table:

SET search_path = accreditation, public;

-- Create account lockouts table for security (progressive lockout feature)
CREATE TABLE IF NOT EXISTS account_lockouts (
  user_id bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  locked_until timestamptz NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  last_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_by_admin boolean NOT NULL DEFAULT false
);

-- Create simple index (without WHERE clause to avoid IMMUTABLE function issue)
CREATE INDEX IF NOT EXISTS account_lockouts_expires ON account_lockouts(locked_until);

-- Verify it worked
SELECT 'account_lockouts table created successfully!' AS status;
