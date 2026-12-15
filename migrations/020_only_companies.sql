-- When set, auto-apply only applies to these companies (Settings, Job preferences).
alter table apply_settings add column if not exists only_companies text[] not null default '{}';
