import "server-only";
import { sql } from "./db";
import { EMPTY_PROFILE, sanitizeProfile } from "./profile";
import type { SearchProfile } from "./types";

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

export async function saveResumeText(userId: string, text: string): Promise<void> {
  await sql(
    `insert into profiles (user_id, data, resume_text, updated_at) values ($1, $2, $3, now())
     on conflict (user_id) do update set resume_text = excluded.resume_text`,
    [userId, JSON.stringify(EMPTY_PROFILE), text],
  );
  // Reviews compare jobs with the old resume, so they are redone against the new one.
  await sql("delete from job_fits where user_id = $1", [userId]);
}
