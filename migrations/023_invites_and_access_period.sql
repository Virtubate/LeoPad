-- Each invited person gets their own invite code (stored encrypted), which works only with their
-- email. `invited_at` is when the invite email last went out.
alter table members add column invite_code text;
alter table members add column invited_at timestamptz;

-- The period a person has access. Null on either side means no limit on that side.
alter table members add column access_from timestamptz;
alter table members add column access_until timestamptz;

-- The Gmail account invite emails are sent from (Settings, Admin). One row at most.
create table mail_sender (
  id integer primary key default 1 check (id = 1),
  address text not null,
  secret_encrypted text not null,
  updated_at timestamptz not null default now()
);
