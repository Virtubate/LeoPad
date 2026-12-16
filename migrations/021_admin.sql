-- The access list (Settings, Admin): who may have an account, and how many applications a day
-- auto-apply may send for them. A person is added by email before they sign up.
create table members (
  email text primary key,
  full_name text not null default '',
  daily_limit integer not null default 10 check (daily_limit between 1 and 25),
  disabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Everyone who already has an account stays on the list, with the limit they have now.
insert into members (email, full_name, daily_limit)
select u.email, coalesce(p.data->>'fullName', ''), least(greatest(coalesce(s.daily_limit, 10), 1), 25)
from users u
left join profiles p on p.user_id = u.id
left join apply_settings s on s.user_id = u.id
on conflict (email) do nothing;

-- One row per AI call: who it was for, what it was for, and what it cost.
create table ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid references users (id) on delete set null,
  kind text not null,
  model text not null,
  prompt_tokens integer not null default 0,
  completion_tokens integer not null default 0,
  cost_usd numeric(12, 6),
  created_at timestamptz not null default now()
);
create index ai_usage_user_idx on ai_usage (user_id, created_at);

-- One row per browser opened to fill a form, with how long it stayed open.
create table browser_usage (
  id bigint generated always as identity primary key,
  user_id uuid references users (id) on delete set null,
  job_key text not null,
  seconds integer not null,
  proxied boolean not null default false,
  created_at timestamptz not null default now()
);
create index browser_usage_user_idx on browser_usage (user_id, created_at);
