import "server-only";
import { answerQuestion, openAnswer } from "./store";
import { signValue, verifySigned } from "@/lib/core/crypto";
import { sql } from "@/lib/core/db";

const LINK_DAYS = 30;

export function appUrl(): string {
  const configured = process.env.APP_URL?.trim() || process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (!configured) return "http://localhost:3000";
  return (configured.startsWith("http") ? configured : `https://${configured}`).replace(/\/$/, "");
}

/** A private link to answer one questions email's questions in the browser, without signing in. */
export function answerLink(digestId: string): string {
  return `${appUrl()}/answer/${signValue(digestId)}`;
}

export interface DigestForm {
  userId: string;
  digestId: string;
  job: { title: string; company: string } | null;
  questions: { id: string; label: string; options: string[]; answer: string | null }[];
}

/** The questions behind a link, or null when the link is forged, unknown or expired. */
export async function digestForToken(token: string): Promise<DigestForm | null> {
  const digestId = verifySigned(token);
  if (!digestId || !/^[0-9a-f-]{36}$/i.test(digestId)) return null;
  const [digest] = await sql<{ user_id: string; question_ids: string[]; title: string | null; company: string | null }>(
    `select e.user_id, e.question_ids, j.title, j.company from question_emails e
     left join jobs j on j.key = e.job_key
     where e.id = $1 and e.created_at > now() - make_interval(days => $2)`,
    [digestId, LINK_DAYS],
  );
  if (!digest) return null;
  const rows = await sql<{ id: string; label: string; options: string[]; answer: string | null }>(
    "select id, label, options, answer from application_questions where user_id = $1 and id = any($2::uuid[])",
    [digest.user_id, digest.question_ids],
  );
  const company = digest.company;
  const questions = digest.question_ids
    .map((id) => rows.find((r) => r.id === id))
    .filter((r) => r !== undefined)
    .map((r) => ({ ...r, answer: openAnswer(r.answer), label: r.label.replaceAll("[Company]", company ?? "the company") }));
  return {
    userId: digest.user_id,
    digestId,
    job: digest.title && company ? { title: digest.title, company } : null,
    questions,
  };
}

/** Saves answers given on the link's page; only the email's own questions, and only listed choices. */
export async function saveDigestAnswers(form: DigestForm, answers: { id: string; answer: string }[]): Promise<number> {
  let saved = 0;
  for (const { id, answer } of answers) {
    const q = form.questions.find((x) => x.id === id);
    const text = answer.trim().slice(0, 2000);
    if (!q || !text || (q.options.length && !q.options.includes(text))) continue;
    if (await answerQuestion(form.userId, id, text)) saved++;
  }
  return saved;
}
