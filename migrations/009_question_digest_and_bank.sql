-- One email per job listing every open question; replies are matched back by this id.
create table question_emails (
  id uuid primary key,
  user_id uuid not null references users (id) on delete cascade,
  job_key text,
  question_ids uuid[] not null,
  created_at timestamptz not null default now()
);

-- Every question any form has asked, shared by all users (labels and choices only, never answers),
-- so people can answer them before a form asks.
create table question_bank (
  question_key text primary key,
  label text not null,
  options text[] not null default '{}',
  times_asked integer not null default 1,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

insert into question_bank (question_key, label, options, times_asked, first_seen_at, last_seen_at)
select distinct on (question_key) question_key, label, options, 1, created_at, created_at
from application_questions
order by question_key, created_at;
