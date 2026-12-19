-- When a person's matches were last rebuilt from every open job. Between rebuilds only jobs
-- first seen since the last run are scored, so an hourly run no longer reads every description.
alter table match_runs add column if not exists full_at timestamptz;
