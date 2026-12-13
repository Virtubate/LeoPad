-- Companies the user never wants auto-applied to (set from Settings or "Ask LeoPad").
alter table apply_settings add column if not exists skip_companies text[] not null default '{}';
