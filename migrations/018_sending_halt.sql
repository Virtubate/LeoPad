-- Set by the watchdog when a submitted application turns out to have gone out incomplete: nothing
-- more is sent for the user until they resume. Unlike paused_until it never ends by itself.
alter table apply_settings add column halted_reason text;
alter table apply_settings add column halted_at timestamptz;
