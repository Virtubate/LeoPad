create table tailored_documents (
  id uuid primary key,
  user_id uuid not null references users (id) on delete cascade,
  job_key text not null,
  focus_role text not null,
  content jsonb not null,
  model text not null,
  created_at timestamptz not null default now()
);
create index tailored_documents_user_job_idx on tailored_documents (user_id, job_key, created_at desc);
create index tailored_documents_user_created_idx on tailored_documents (user_id, created_at desc);
