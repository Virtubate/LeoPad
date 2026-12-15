-- One row per time the watchdog paused sending after an application went out incomplete, with
-- the self-checks that followed. Sending resumes by itself when a check comes back clean.
create table sending_halts (
  id uuid primary key,
  user_id uuid not null references users (id) on delete cascade,
  attempt_id uuid,
  job_key text not null,
  reason text not null,
  -- The release that sent the incomplete application.
  version text not null,
  created_at timestamptz not null default now(),
  -- The release the counts below belong to; they start again on a new release.
  check_version text,
  -- Checks that reached a verdict and found the problem still there.
  checks integer not null default 0,
  -- Checks that couldn't reach a verdict (the form wouldn't load, a captcha).
  tries integer not null default 0,
  checked_at timestamptz,
  check_conclusive boolean,
  check_note text,
  cleared_at timestamptz,
  -- The release whose check cleared it.
  cleared_version text
);

create index sending_halts_open on sending_halts (created_at) where cleared_at is null;
