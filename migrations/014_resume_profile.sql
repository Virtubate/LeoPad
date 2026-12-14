-- The resume in structured form (jobs, education, skills...), read by the AI and edited by the user.
alter table profiles add column resume_profile jsonb;
alter table profiles add column resume_profile_at timestamptz;
