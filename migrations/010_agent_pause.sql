-- Lets the user pause auto-apply for a while (for example until tomorrow) without turning it off.
alter table apply_settings add column if not exists paused_until timestamptz;
