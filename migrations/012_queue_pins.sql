-- "Move to top" in the backlog: pinned fits go first, most recently pinned first.
alter table job_fits add column if not exists pinned_at timestamptz;
