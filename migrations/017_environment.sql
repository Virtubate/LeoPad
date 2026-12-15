-- What this database is. A new database counts as production until told otherwise; a development
-- copy is marked 'dev' (scripts/prepare-dev-db.mjs). Only the live deployment may use a production
-- database, so a test server pointed at it by mistake refuses to start working.
create table environment (
  id boolean primary key default true check (id),
  name text not null
);
insert into environment (name) values ('production');
