import "server-only";
import { randomUUID } from "node:crypto";
import {
  EMPTY_APPLICATION_PROFILE,
  missingAnswers,
  questionKey,
  sanitizeApplicationProfile,
  type ApplicationProfile,
} from "./application-profile";
import { decrypt, encrypt } from "./crypto";
import { sql } from "./db";

export async function getApplicationProfile(userId: string): Promise<ApplicationProfile | null> {
  const [row] = await sql<{ data_encrypted: string }>(
    "select data_encrypted from application_profiles where user_id = $1",
    [userId],
  );
  if (!row) return null;
  return { ...EMPTY_APPLICATION_PROFILE, ...sanitizeApplicationProfile(JSON.parse(decrypt(row.data_encrypted))) };
}

export async function saveApplicationProfile(userId: string, profile: ApplicationProfile): Promise<void> {
  await sql(
    `insert into application_profiles (user_id, data_encrypted, complete, updated_at) values ($1, $2, $3, now())
     on conflict (user_id) do update
       set data_encrypted = excluded.data_encrypted, complete = excluded.complete, updated_at = now()`,
    [userId, encrypt(JSON.stringify(profile)), missingAnswers(profile).length === 0],
  );
}

export interface SavedQuestion {
  id: string;
  label: string;
  options: string[];
  answer: string | null;
}

export async function listQuestions(userId: string): Promise<SavedQuestion[]> {
  return sql<SavedQuestion>(
    `select id, label, options, answer from application_questions
     where user_id = $1 order by answer is not null, created_at desc limit 200`,
    [userId],
  );
}

export async function savedAnswers(userId: string): Promise<Map<string, string>> {
  const rows = await sql<{ question_key: string; answer: string }>(
    "select question_key, answer from application_questions where user_id = $1 and answer is not null",
    [userId],
  );
  return new Map(rows.map((r) => [r.question_key, r.answer]));
}

/** Records a question a form asked that the profile couldn't answer, once per user. */
export async function recordQuestion(userId: string, label: string, options: string[], jobKey: string): Promise<void> {
  await sql(
    `insert into application_questions (id, user_id, question_key, label, options, first_job_key)
     values ($1, $2, $3, $4, $5, $6) on conflict (user_id, question_key) do nothing`,
    [randomUUID(), userId, questionKey(label), label.slice(0, 500), options.slice(0, 50), jobKey],
  );
}

export async function answerQuestion(userId: string, id: string, answer: string | null): Promise<boolean> {
  const rows = await sql(
    `update application_questions set answer = $3, answered_at = case when $3::text is null then null else now() end
     where id = $1 and user_id = $2 returning id`,
    [id, userId, answer],
  );
  return rows.length > 0;
}
