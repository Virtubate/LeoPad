alter table application_questions add column notified_at timestamptz;
alter table application_questions add column reply_unmatched boolean not null default false;

alter table apply_attempts add column tailored_document_id uuid;
alter table apply_attempts add column cover_letter_attached boolean not null default false;
