-- Migration: modules 08 (Faculty Profile) and 09 (Programs Attended by Faculty)
-- Date: 2026-12-18
-- Source: meeting notes of 05/12/2026.
--
-- Run ONCE against a database that was created from the earlier core.sql/build.py.
-- Fresh installs do not need this file: database/build.py already produces the new layout.
--
-- !! This DROPS columns (see README "Module 08/09 changes"). Take a backup first. !!
-- Values that can be carried over are moved into the new structure before the drop.

BEGIN;
SET LOCAL search_path = accreditation, public;

-- ---------------------------------------------------------------- module 08
-- Old single-text specialisation becomes child rows (split on comma / semicolon).
-- (Child tables are created first so the old values can be copied into them.)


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

-- ---------------------------------------------------------------- module 08 data carry-over
INSERT INTO faculty_specialisations (record_id, specialisation)
SELECT DISTINCT record_id, trim(part)
FROM faculty_profiles, LATERAL regexp_split_to_table(specialisation, '\s*[,;]\s*') AS part
WHERE specialisation IS NOT NULL AND length(trim(part)) BETWEEN 1 AND 200
ON CONFLICT DO NOTHING;

ALTER TABLE faculty_profiles DROP CONSTRAINT IF EXISTS faculty_profiles_employment_type_check;
ALTER TABLE faculty_profiles DROP CONSTRAINT IF EXISTS faculty_profiles_cadre_check;

UPDATE faculty_profiles SET employment_type = CASE employment_type
    WHEN 'Full-time' THEN 'Permanent' WHEN 'Contract' THEN 'Contractual' ELSE NULL END
  WHERE employment_type IS NOT NULL;
-- Old cadre meant Teaching / Non-teaching; new cadre is the rank. Old values cannot be mapped.
UPDATE faculty_profiles SET cadre = NULL WHERE cadre IS NOT NULL;

ALTER TABLE faculty_profiles
  ADD CONSTRAINT faculty_profiles_employment_type_check CHECK (employment_type IN ('Permanent','Contractual')),
  ADD CONSTRAINT faculty_profiles_cadre_check CHECK (cadre IN ('Professor','Assistant Professor'));

ALTER TABLE faculty_profiles RENAME COLUMN number_of_scholars_registered TO number_of_research_scholars_registered;
ALTER TABLE faculty_profiles RENAME CONSTRAINT faculty_profiles_number_of_scholars_registered_check
  TO faculty_profiles_number_of_research_scholars_registered_check;

ALTER TABLE faculty_profiles
  DROP COLUMN IF EXISTS category,
  DROP COLUMN IF EXISTS nature_of_appointment,
  DROP COLUMN IF EXISTS pay_scale_pay_level,
  DROP COLUMN IF EXISTS university_approval_status,
  DROP COLUMN IF EXISTS university_approval_ref_no,
  DROP COLUMN IF EXISTS joining_date,
  DROP COLUMN IF EXISTS date_of_last_promotion,
  DROP COLUMN IF EXISTS leaving_date,
  DROP COLUMN IF EXISTS employment_status,
  DROP COLUMN IF EXISTS highest_qualification,
  DROP COLUMN IF EXISTS ug_education_details,
  DROP COLUMN IF EXISTS pg_education_details,
  DROP COLUMN IF EXISTS phd_education_details,
  DROP COLUMN IF EXISTS certifications,
  DROP COLUMN IF EXISTS specialisation,
  DROP COLUMN IF EXISTS research_interests,
  DROP COLUMN IF EXISTS total_experience,
  DROP COLUMN IF EXISTS email,
  DROP COLUMN IF EXISTS phone,
  DROP COLUMN IF EXISTS orcid_id,
  DROP COLUMN IF EXISTS scopus_id,
  DROP COLUMN IF EXISTS google_scholar_id,
  DROP COLUMN IF EXISTS vidwan_or_other_research_profile_link,
  DROP COLUMN IF EXISTS sanctioned_posts,
  DROP COLUMN IF EXISTS previous_experience,
  DROP COLUMN IF EXISTS phd_guidance;

-- ---------------------------------------------------------------- module 09
-- Old single funding columns become funding rows. Only complete, valid rows are carried over.
INSERT INTO faculty_program_funding (record_id, sponsoring_body, support_type, amount)
SELECT record_id, sponsoring_body_for_the_support,
       (SELECT v FROM unnest(ARRAY['Registration fee','Travel','Accommodation','Membership fee']) v
         WHERE lower(v) = lower(trim(support_type))),
       amount_supported
FROM faculty_programs
WHERE sponsoring_body_for_the_support IS NOT NULL AND amount_supported IS NOT NULL
  AND lower(trim(support_type)) IN ('registration fee','travel','accommodation','membership fee');

DO $$
DECLARE skipped int;
BEGIN
  SELECT count(*) INTO skipped FROM faculty_programs
   WHERE (sponsoring_body_for_the_support IS NOT NULL OR support_type IS NOT NULL OR amount_supported IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM faculty_program_funding f WHERE f.record_id = faculty_programs.record_id);
  IF skipped > 0 THEN
    RAISE NOTICE '% program record(s) had incomplete legacy funding data that was not carried over', skipped;
  END IF;
END $$;

ALTER TABLE faculty_programs DROP CONSTRAINT IF EXISTS faculty_programs_type_check;
-- "Orientation" is no longer a valid type; those rows must be re-classified by hand.
UPDATE faculty_programs SET type = NULL WHERE type = 'Orientation';
ALTER TABLE faculty_programs
  ADD CONSTRAINT faculty_programs_type_check
  CHECK (type IN ('Workshop','Seminar','STTP','FDP','Conference','Certificate Program'));

ALTER TABLE faculty_programs
  DROP COLUMN IF EXISTS sponsoring_body_for_the_support,
  DROP COLUMN IF EXISTS support_type,
  DROP COLUMN IF EXISTS amount_supported;

COMMIT;
