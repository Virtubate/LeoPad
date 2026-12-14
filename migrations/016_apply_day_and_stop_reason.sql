-- The user's time zone, so "today" for the daily application limit is their calendar day. The app
-- sets it from the browser on the next visit; until then the default applies.
alter table apply_settings add column time_zone text not null default 'America/Los_Angeles';

-- Why scheduled applications can't go out for this user right now (Settings incomplete, a daily
-- allowance used up, the AI account out of credits), so the app can say so. Null when nothing is in the way.
alter table apply_settings add column stopped_reason text;
