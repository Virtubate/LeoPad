import "server-only";
import { randomUUID } from "node:crypto";
import {
  EMPTY_APPLICATION_PROFILE,
  generalizeLabel,
  missingAnswers,
  questionKey,
  sanitizeApplicationProfile,
  type ApplicationProfile,
} from "@/lib/profile/application-profile";
import { acceptOption } from "./rules";
import { decrypt, encrypt } from "@/lib/core/crypto";
import { sql } from "@/lib/core/db";
import { extractReply, matchOption, parseDigestReply } from "./question-mail";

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

/** Saved answers are encrypted at rest, like the profile. */
const sealAnswer = (answer: string | null): string | null => (answer === null ? null : encrypt(answer));

/** Encrypts answers that were saved before answers were encrypted at rest. Returns how many it sealed. */
export async function sealLegacyAnswers(limit = 500): Promise<number> {
  const rows = await sql<{ id: string; answer: string }>(
    "select id, answer from application_questions where answer is not null and answer not like 'v1.%' limit $1",
    [limit],
  );
  for (const row of rows) {
    await sql("update application_questions set answer = $2 where id = $1 and answer = $3", [row.id, encrypt(row.answer), row.answer]);
  }
  return rows.length;
}

/** Reads a stored answer, whether it was saved as plain text or encrypted. */
export function openAnswer(stored: string | null): string | null {
  if (stored === null || !stored.startsWith("v1.")) return stored;
  try {
    return decrypt(stored);
  } catch {
    return stored;
  }
}

export type AnswerSource = "user" | "ai";

export interface SavedQuestion {
  id: string;
  label: string;
  options: string[];
  answer: string | null;
  /** Who answered: the user, or the AI filling a form for them. */
  source: AnswerSource;
  /** The job and employer whose form first asked it. */
  jobKey: string | null;
  company: string | null;
  title: string | null;
}

export async function listQuestions(userId: string): Promise<SavedQuestion[]> {
  const rows = await sql<SavedQuestion>(
    `select q.id, q.label, q.options, q.answer, q.source, q.first_job_key as "jobKey", j.company, j.title from application_questions q
     left join jobs j on j.key = q.first_job_key
     where q.user_id = $1 order by q.answer is not null, q.created_at desc limit 300`,
    [userId],
  );
  return rows.map((r) => ({ ...r, answer: openAnswer(r.answer) }));
}

/** Every saved answer, keyed by the question's key. */
export async function savedAnswers(userId: string): Promise<Map<string, string>> {
  const rows = await sql<{ question_key: string; answer: string }>(
    "select question_key, answer from application_questions where user_id = $1 and answer is not null",
    [userId],
  );
  return new Map(rows.map((r) => [r.question_key, openAnswer(r.answer)!]));
}

/** Recent questions with their answers, as examples of how this user answers forms. */
export async function answeredExamples(userId: string, limit = 80): Promise<{ question: string; answer: string }[]> {
  const rows = await sql<{ label: string; answer: string }>(
    "select label, answer from application_questions where user_id = $1 and answer is not null order by answered_at desc nulls last limit $2",
    [userId, limit],
  );
  return rows.map((r) => ({ question: r.label, answer: openAnswer(r.answer)! }));
}

/**
 * Saves an answer the AI gave on a form, so the same question gets the same answer next time and
 * the user can see and correct it. Never replaces an answer that is already saved.
 */
export async function rememberAiAnswer(
  userId: string,
  rawLabel: string,
  options: string[],
  answer: string,
  jobKey: string,
  company?: string,
): Promise<void> {
  const label = generalizeLabel(rawLabel, company);
  await sql(
    `insert into application_questions (id, user_id, question_key, label, options, answer, answered_at, first_job_key, source)
     values ($1, $2, $3, $4, $5, $6, now(), $7, 'ai')
     on conflict (user_id, question_key) do update set answer = excluded.answer, answered_at = now(), source = 'ai'
       where application_questions.answer is null`,
    [randomUUID(), userId, questionKey(label), label.slice(0, 500), options.slice(0, MAX_OPTIONS), sealAnswer(answer), jobKey],
  );
}

/** Enough for a full country list. */
const MAX_OPTIONS = 300;

/**
 * Records a question a form asked that the profile couldn't answer, once per user, and adds it
 * to the bank every user sees (the question only, never anyone's answer).
 */
export async function recordQuestion(
  userId: string,
  rawLabel: string,
  options: string[],
  jobKey: string,
  company?: string,
): Promise<void> {
  const label = generalizeLabel(rawLabel, company);
  const key = questionKey(label);
  const rows = await sql(
    `insert into application_questions (id, user_id, question_key, label, options, first_job_key)
     values ($1, $2, $3, $4, $5, $6) on conflict (user_id, question_key) do nothing returning id`,
    [randomUUID(), userId, key, label.slice(0, 500), options.slice(0, MAX_OPTIONS), jobKey],
  );
  if (!rows.length && options.length) {
    await sql(
      `update application_questions set options = $3
       where user_id = $1 and question_key = $2 and cardinality(options) < cardinality($3::text[])`,
      [userId, key, options.slice(0, MAX_OPTIONS)],
    );
  }
  await sql(
    `insert into question_bank (question_key, label, options) values ($1, $2, $3)
     on conflict (question_key) do update set times_asked = question_bank.times_asked + $4, last_seen_at = now(),
       options = case when cardinality(excluded.options) > 0 then excluded.options else question_bank.options end`,
    [key, label.slice(0, 500), options.slice(0, MAX_OPTIONS), rows.length],
  );
}

export interface BankQuestion {
  key: string;
  label: string;
  options: string[];
  timesAsked: number;
}

/** Questions other forms have asked that this user hasn't answered or been asked yet. */
export async function listBankQuestions(userId: string, limit = 200): Promise<BankQuestion[]> {
  const rows = await sql<BankQuestion>(
    `select b.question_key as key, b.label, b.options, b.times_asked as "timesAsked" from question_bank b
     where not exists (select 1 from application_questions q where q.user_id = $1 and q.question_key = b.question_key)
     order by b.times_asked desc, b.last_seen_at desc limit $2`,
    [userId, limit],
  );
  return rows.filter((q) => acceptOption(q.label, q.options) === null);
}

/** Saves an answer to a bank question before any form has asked this user. */
export async function answerBankQuestion(userId: string, key: string, answer: string): Promise<boolean> {
  const [b] = await sql<{ label: string; options: string[] }>("select label, options from question_bank where question_key = $1", [key]);
  if (!b) return false;
  await sql(
    `insert into application_questions (id, user_id, question_key, label, options, answer, answered_at)
     values ($1, $2, $3, $4, $5, $6, now())
     on conflict (user_id, question_key) do update set answer = excluded.answer, answered_at = now(), source = 'user'`,
    [randomUUID(), userId, key, b.label, b.options, sealAnswer(answer)],
  );
  return true;
}

/**
 * Saves the answers in a reply to a digest email. Questions left out of the reply, or whose
 * answer matches none of the choices, are queued for the next email. Returns how many were saved.
 */
export async function answerFromDigestReply(userId: string, digestId: string, replyBody: string): Promise<number> {
  const [digest] = await sql<{ question_ids: string[] }>(
    "select question_ids from question_emails where id = $1 and user_id = $2",
    [digestId, userId],
  );
  if (!digest) return 0;
  const rows = await sql<{ id: string; options: string[]; answer: string | null }>(
    "select id, options, answer from application_questions where user_id = $1 and id = any($2::uuid[])",
    [userId, digest.question_ids],
  );
  // Keep the numbering the email showed, even if some of its questions were deleted since.
  const ordered = digest.question_ids.map((id) => rows.find((r) => r.id === id));
  const answers = parseDigestReply(replyBody, ordered.map((q) => ({ options: q?.options ?? [] })));
  let saved = 0;
  for (const [i, q] of ordered.entries()) {
    if (!q || q.answer !== null) continue;
    if (answers[i] !== null && (await answerQuestion(userId, q.id, answers[i]))) saved++;
    else {
      await sql("update application_questions set notified_at = null, reply_unmatched = true where id = $1 and user_id = $2", [q.id, userId]);
    }
  }
  return saved;
}

/**
 * Saves the answer from an email reply to a question LeoPad sent. A reply that matches none
 * of the choices queues the question to be emailed again.
 */
export async function answerFromReply(userId: string, id: string, replyBody: string): Promise<boolean> {
  const [q] = await sql<{ options: string[]; answer: string | null }>(
    "select options, answer from application_questions where id = $1 and user_id = $2",
    [id, userId],
  );
  if (!q || q.answer !== null) return false;
  const answer = matchOption(extractReply(replyBody), q.options);
  if (answer === null) {
    await sql("update application_questions set notified_at = null, reply_unmatched = true where id = $1 and user_id = $2", [id, userId]);
    return false;
  }
  return answerQuestion(userId, id, answer);
}

/** Saves the user's own answer to a question (or clears it with null). */
export async function answerQuestion(userId: string, id: string, answer: string | null): Promise<boolean> {
  const rows = await sql(
    `update application_questions set answer = $3, source = 'user', answered_at = case when $3::text is null then null else now() end
     where id = $1 and user_id = $2 returning id`,
    [id, userId, sealAnswer(answer)],
  );
  return rows.length > 0;
}
