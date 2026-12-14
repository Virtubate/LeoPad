-- The quick title screen that runs before full fit reviews: which matches are worth a full read.
create table job_screens (
  user_id uuid not null references users (id) on delete cascade,
  job_key text not null,
  keep boolean not null,
  created_at timestamptz not null default now(),
  primary key (user_id, job_key)
);
