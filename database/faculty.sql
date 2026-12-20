-- Child tables for module 08 (Faculty Profile) and module 09 (Programs Attended by Faculty).
-- Included by database/build.py for fresh installs; mirrored in
-- database/migrations/2026-12-18_faculty_modules.sql for databases that already exist.

CREATE TABLE IF NOT EXISTS faculty_specialisations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  record_id uuid NOT NULL REFERENCES faculty_profiles(record_id) ON DELETE CASCADE,
  specialisation text NOT NULL CHECK (length(trim(specialisation)) BETWEEN 1 AND 200),
  UNIQUE (record_id, specialisation)
);

CREATE TABLE IF NOT EXISTS faculty_guide_scopes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  record_id uuid NOT NULL REFERENCES faculty_profiles(record_id) ON DELETE CASCADE,
  school_id bigint NOT NULL REFERENCES schools,
  department_id bigint NOT NULL,
  programme_id bigint,
  domain text CHECK (domain IS NULL OR length(trim(domain)) BETWEEN 1 AND 200),
  FOREIGN KEY (department_id, school_id) REFERENCES departments(id, school_id),
  FOREIGN KEY (programme_id, department_id) REFERENCES programmes(id, department_id)
);
CREATE INDEX IF NOT EXISTS faculty_guide_scopes_record ON faculty_guide_scopes(record_id);
CREATE INDEX IF NOT EXISTS faculty_guide_scopes_dept ON faculty_guide_scopes(school_id, department_id);

CREATE TABLE IF NOT EXISTS faculty_program_proofs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  record_id uuid NOT NULL REFERENCES faculty_programs(record_id) ON DELETE CASCADE,
  proof_type text NOT NULL CHECK (proof_type IN ('Certificate','Brochure','Invitation','Sanction Letter','Funding Proof','Other')),
  kind text NOT NULL CHECK (kind IN ('file','link')),
  url text,
  filename text,
  content_type text,
  content bytea,
  added_on timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (kind = 'link' AND url IS NOT NULL AND filename IS NULL AND content_type IS NULL AND content IS NULL)
    OR
    (kind = 'file' AND url IS NULL AND filename IS NOT NULL AND content_type IS NOT NULL
       AND content IS NOT NULL AND octet_length(content) BETWEEN 1 AND 3145728)
  )
);
CREATE INDEX IF NOT EXISTS faculty_program_proofs_record ON faculty_program_proofs(record_id);

CREATE TABLE IF NOT EXISTS faculty_program_funding (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  record_id uuid NOT NULL REFERENCES faculty_programs(record_id) ON DELETE CASCADE,
  sponsoring_body text NOT NULL CHECK (sponsoring_body IN ('Institution','AICTE','University','Other')),
  support_type text NOT NULL CHECK (support_type IN ('Registration fee','Travel','Accommodation','Membership fee')),
  amount numeric(16,2) NOT NULL CHECK (amount >= 0)
);
CREATE INDEX IF NOT EXISTS faculty_program_funding_record ON faculty_program_funding(record_id);

REVOKE ALL ON faculty_specialisations, faculty_guide_scopes, faculty_program_proofs, faculty_program_funding FROM PUBLIC;

-- Previous experience (module 08): one row per earlier employer.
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

-- Photo (module 08): one image per profile.
CREATE TABLE IF NOT EXISTS faculty_profile_photos (
  record_id uuid PRIMARY KEY REFERENCES faculty_profiles(record_id) ON DELETE CASCADE,
  content_type text NOT NULL CHECK (content_type IN ('image/png','image/jpeg')),
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 2097152),
  updated_on timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON faculty_previous_experience, faculty_profile_photos FROM PUBLIC;
