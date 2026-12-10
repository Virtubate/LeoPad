alter table profiles add column resume_pdf bytea;

create table apply_settings (
  user_id uuid primary key references users (id) on delete cascade,
  enabled boolean not null default false,
  daily_limit integer not null default 10,
  min_verdict text not null default 'good',
  updated_at timestamptz not null default now()
);

create table apply_attempts (
  id uuid primary key,
  user_id uuid not null references users (id) on delete cascade,
  job_key text not null,
  mode text not null,
  status text not null,
  reason text,
  answers jsonb not null default '[]',
  screenshot bytea,
  browser_session text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index apply_attempts_user_created_idx on apply_attempts (user_id, created_at desc);
create index apply_attempts_user_job_idx on apply_attempts (user_id, job_key);

create table email_accounts (
  user_id uuid primary key references users (id) on delete cascade,
  address text not null,
  secret_encrypted text not null,
  last_uid bigint not null default 0,
  last_sync_at timestamptz,
  status text not null default 'new',
  error text,
  updated_at timestamptz not null default now()
);

create table inbound_emails (
  id uuid primary key,
  user_id uuid not null references users (id) on delete cascade,
  message_id text not null,
  from_address text not null,
  from_name text not null,
  subject text not null,
  received_at timestamptz not null,
  excerpt text not null,
  category text not null,
  code text,
  job_key text,
  created_at timestamptz not null default now(),
  unique (user_id, message_id)
);
create index inbound_emails_user_received_idx on inbound_emails (user_id, received_at desc);

