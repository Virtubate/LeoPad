create table job_fits (
  user_id uuid not null references users (id) on delete cascade,
  job_key text not null,
  score real not null,
  verdict text not null,
  summary text not null,
  requirements jsonb not null,
  gaps text[] not null default '{}',
  model text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, job_key)
);
create index job_fits_user_created_idx on job_fits (user_id, created_at desc);
