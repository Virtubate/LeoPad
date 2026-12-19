-- A fingerprint of what a posting says. A board refresh compares it with what the board returns and
-- writes only the postings that are new or changed, instead of writing every description again.
alter table jobs add column if not exists content_hash text;
