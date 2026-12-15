import "server-only";
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import { answerLink } from "./links";
import { decrypt } from "@/lib/core/crypto";
import { sql } from "@/lib/core/db";
import { isLive } from "@/lib/core/live";
import { digestEmail } from "./question-mail";

const EMAILS_PER_RUN = 3;
const QUESTIONS_PER_EMAIL = 25;

/**
 * Emails the open questions forms asked, one email per job listing all of that job's questions,
 * to the user's application inbox from that same Gmail account. Replies are read back by
 * `syncInbox`. Returns how many emails were sent. Only the live deployment sends email.
 */
export async function sendQuestionEmails(userId: string): Promise<number> {
  if (!isLive()) return 0;
  const [account] = await sql<{ address: string; secret_encrypted: string }>(
    "select address, secret_encrypted from email_accounts where user_id = $1 and status = 'connected'",
    [userId],
  );
  if (!account) return 0;
  const questions = await sql<{
    id: string; label: string; options: string[]; job_key: string | null; title: string | null; company: string | null;
  }>(
    `select q.id, q.label, q.options, q.first_job_key as job_key, j.title, j.company
     from application_questions q left join jobs j on j.key = q.first_job_key
     where q.user_id = $1 and q.answer is null and q.notified_at is null
     order by q.created_at`,
    [userId],
  );
  if (!questions.length) return 0;
  const byJob = new Map<string, typeof questions>();
  for (const q of questions) {
    const key = q.job_key ?? "";
    byJob.set(key, [...(byJob.get(key) ?? []), q]);
  }

  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: account.address, pass: decrypt(account.secret_encrypted).replace(/\s+/g, "") },
  });
  let sent = 0;
  try {
    for (const [jobKey, all] of [...byJob].slice(0, EMAILS_PER_RUN)) {
      const group = all.slice(0, QUESTIONS_PER_EMAIL);
      const id = randomUUID();
      const job = group[0].title && group[0].company ? { title: group[0].title, company: group[0].company } : null;
      const mail = digestEmail(id, group, job, answerLink(id));
      await sql("insert into question_emails (id, user_id, job_key, question_ids) values ($1, $2, $3, $4)", [
        id, userId, jobKey || null, group.map((q) => q.id),
      ]);
      await transport.sendMail({
        from: `LeoPad <${account.address}>`, to: account.address, replyTo: account.address,
        subject: mail.subject, text: mail.text, html: mail.html,
      });
      await sql(
        "update application_questions set notified_at = now(), reply_unmatched = false where user_id = $1 and id = any($2::uuid[])",
        [userId, group.map((q) => q.id)],
      );
      sent++;
    }
  } finally {
    transport.close();
  }
  return sent;
}
