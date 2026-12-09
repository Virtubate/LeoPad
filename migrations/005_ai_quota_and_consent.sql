create table ai_quota (
  user_id uuid not null references users (id) on delete cascade,
  kind text not null,
  day date not null,
  used integer not null default 0,
  primary key (user_id, kind, day)
);

alter table profiles add column ai_consent_at timestamptz;
