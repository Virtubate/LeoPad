-- The admin: the one account that sees Settings, Admin and manages the access list.
alter table members add column is_admin boolean not null default false;

-- LeoPad had a single owner before the access list existed, so the oldest account is the admin's.
update members set is_admin = true
where email = (select email from users order by created_at, id limit 1);
