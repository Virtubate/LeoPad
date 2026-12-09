create table application_profiles (
  user_id uuid primary key references users (id) on delete cascade,
  data_encrypted text not null,
  complete boolean not null default false,
  updated_at timestamptz not null default now()
);

create table application_questions (
  id uuid primary key,
  user_id uuid not null references users (id) on delete cascade,
  question_key text not null,
  label text not null,
  options text[] not null default '{}',
  answer text,
  first_job_key text,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  unique (user_id, question_key)
);
create index application_questions_open_idx on application_questions (user_id) where answer is null;
