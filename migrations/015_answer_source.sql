-- Who gave a saved answer: the user, or the AI answering a form on their behalf (shown so the user can correct it).
alter table application_questions add column source text not null default 'user' check (source in ('user', 'ai'));
