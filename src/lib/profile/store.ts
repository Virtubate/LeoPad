import "server-only";
import { sql } from "@/lib/core/db";
import { EMPTY_PROFILE, sanitizeProfile } from "./profile";
import type { SearchProfile } from "@/lib/core/types";

export async function getProfile(userId: string): Promise<{ profile: SearchProfile; hasResume: boolean } | null> {
  const [row] = await sql<{ data: Record<string, unknown>; has_resume: boolean }>(
    "select data, resume_text is not null as has_resume from profiles where user_id = $1",
    [userId],
  );
  if (!row) return null;
  return { profile: { ...EMPTY_PROFILE, ...sanitizeProfile(row.data) }, hasResume: row.has_resume };
}

export async function saveProfile(userId: string, profile: SearchProfile): Promise<void> {
  await sql(
    `insert into profiles (user_id, data, updated_at) values ($1, $2, now())
     on conflict (user_id) do update set data = excluded.data, updated_at = now()`,
    [userId, JSON.stringify(profile)],
  );
}

export async function hasAiConsent(userId: string): Promise<boolean> {
  const [row] = await sql<{ ok: boolean }>("select ai_consent_at is not null as ok from profiles where user_id = $1", [userId]);
  return row?.ok ?? false;
}

export async function setAiConsent(userId: string, enabled: boolean): Promise<void> {
  await sql(
    `insert into profiles (user_id, data, ai_consent_at, updated_at) values ($1, $2, case when $3 then now() end, now())
     on conflict (user_id) do update set ai_consent_at = case when $3 then coalesce(profiles.ai_consent_at, now()) end`,
    [userId, JSON.stringify(EMPTY_PROFILE), enabled],
  );
}

export async function saveResumeText(userId: string, text: string, pdf: Uint8Array): Promise<void> {
  await sql(
    `insert into profiles (user_id, data, resume_text, resume_pdf, updated_at) values ($1, $2, $3, $4, now())
     on conflict (user_id) do update set resume_text = excluded.resume_text, resume_pdf = excluded.resume_pdf`,
    [userId, JSON.stringify(EMPTY_PROFILE), text, Buffer.from(pdf)],
  );
  // Reviews compare jobs with the old resume, so they are redone against the new one.
  await sql("delete from job_fits where user_id = $1", [userId]);
}
