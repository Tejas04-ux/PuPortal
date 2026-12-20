-- Migration: Faculty Profile (08) and Programs Attended (09) form update.
-- Run ONCE against a database that already has 2026-12-18_faculty_modules.sql applied.
-- Fresh installs do not need it (database/build.py output already includes everything).
-- Additive only: nothing is dropped, existing records keep their data.

BEGIN;
SET LOCAL search_path = accreditation, public;

ALTER TABLE faculty_profiles
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS teaching_experience numeric(16,2) CHECK (teaching_experience >= 0),
  ADD COLUMN IF NOT EXISTS industry_experience numeric(16,2) CHECK (industry_experience >= 0),
  ADD COLUMN IF NOT EXISTS research_experience numeric(16,2) CHECK (research_experience >= 0),
  ADD COLUMN IF NOT EXISTS employment_status text CHECK (employment_status IN ('Active', 'Resigned', 'Retired')),
  ADD COLUMN IF NOT EXISTS university_approval_status text CHECK (university_approval_status IN ('Approved', 'Pending', 'Not Approved')),
  ADD COLUMN IF NOT EXISTS university_approval_reference_number text,
  ADD COLUMN IF NOT EXISTS joining_date date,
  ADD COLUMN IF NOT EXISTS date_of_last_promotion date,
  ADD COLUMN IF NOT EXISTS leaving_date date,
  ADD COLUMN IF NOT EXISTS additional_responsibilities text,
  ADD COLUMN IF NOT EXISTS orcid_id text,
  ADD COLUMN IF NOT EXISTS scopus_id text,
  ADD COLUMN IF NOT EXISTS google_scholar_id text;

ALTER TABLE faculty_profiles DROP CONSTRAINT IF EXISTS faculty_profiles_employment_type_check;
ALTER TABLE faculty_profiles DROP CONSTRAINT IF EXISTS faculty_profiles_cadre_check;
ALTER TABLE faculty_profiles
  ADD CONSTRAINT faculty_profiles_employment_type_check CHECK (employment_type IN ('Permanent','Contractual','Visiting')),
  ADD CONSTRAINT faculty_profiles_cadre_check CHECK (cadre IN ('Professor','Assistant Professor','Ad-hoc','Visiting'));

ALTER TABLE faculty_programs ADD COLUMN IF NOT EXISTS faculty_employee_id text;

CREATE TABLE IF NOT EXISTS faculty_previous_experience (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  record_id uuid NOT NULL REFERENCES faculty_profiles(record_id) ON DELETE CASCADE,
  employer text NOT NULL CHECK (length(trim(employer)) BETWEEN 1 AND 200),
  role text NOT NULL CHECK (length(trim(role)) BETWEEN 1 AND 200),
  from_date date NOT NULL,
  to_date date,
  CHECK (to_date IS NULL OR to_date >= from_date)
);
CREATE INDEX IF NOT EXISTS faculty_previous_experience_record ON faculty_previous_experience(record_id);

CREATE TABLE IF NOT EXISTS faculty_profile_photos (
  record_id uuid PRIMARY KEY REFERENCES faculty_profiles(record_id) ON DELETE CASCADE,
  content_type text NOT NULL CHECK (content_type IN ('image/png','image/jpeg')),
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 2097152),
  updated_on timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON faculty_previous_experience, faculty_profile_photos FROM PUBLIC;

-- Keep the column comments (used by the field dictionary) in line with the catalog.
COMMENT ON COLUMN faculty_profiles.employee_id IS 'Employee ID';
COMMIT;
