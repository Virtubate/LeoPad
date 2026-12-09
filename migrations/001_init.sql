create table users (
  id uuid primary key,
  email text not null unique,
  password_hash text not null,
  failed_logins integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index sessions_user_idx on sessions (user_id);

create table profiles (
  user_id uuid primary key references users (id) on delete cascade,
  data jsonb not null,
  resume_text text,
  updated_at timestamptz not null default now()
);

create table boards (
  source text not null,
  slug text not null,
  name text not null,
  last_fetched_at timestamptz,
  last_error text,
  job_count integer not null default 0,
  primary key (source, slug)
);

create table jobs (
  key text primary key,
  source text not null,
  board text not null,
  company text not null,
  external_id text not null,
  title text not null,
  url text not null,
  apply_url text not null,
  location text not null,
  description text not null,
  remote boolean not null default false,
  department text not null default '',
  posted_at timestamptz,
  compensation text not null default '',
  active boolean not null default true,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index jobs_board_idx on jobs (source, board);
create index jobs_active_idx on jobs (active);

create table matches (
  user_id uuid not null references users (id) on delete cascade,
  job_key text not null references jobs (key) on delete cascade,
  score real not null,
  title_score real not null,
  skill_score real not null,
  seniority_score real not null,
  matched_skills text[] not null,
  sponsorship text not null,
  notes text[] not null,
  locations text[] not null,
  posting_count integer not null default 1,
  primary key (user_id, job_key)
);

create table match_runs (
  user_id uuid primary key references users (id) on delete cascade,
  computed_at timestamptz not null,
  jobs_considered integer not null,
  filtered_count integer not null
);

create table applications (
  id uuid primary key,
  user_id uuid not null references users (id) on delete cascade,
  job_key text not null,
  company text not null,
  title text not null,
  role_key text not null,
  url text not null,
  status text not null,
  notes text not null default '',
  applied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, job_key)
);
create index applications_role_idx on applications (user_id, role_key);

create table locks (
  name text primary key,
  locked_until timestamptz not null
);
