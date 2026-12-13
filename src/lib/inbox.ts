import "server-only";
import { randomUUID } from "node:crypto";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { answerFromDigestReply, answerFromReply } from "./application-store";
import { decrypt, encrypt } from "./crypto";
import { sql } from "./db";
import { classifyEmail, extractCode, matchApplication, type EmailCategory } from "./email-classify";
import { isReply, parseDigestTag, parseQuestionTag } from "./question-mail";
import { htmlToText } from "./text";

const FIRST_SYNC_DAYS = 14;
const MAX_PER_SYNC = 60;

function client(address: string, appPassword: string): ImapFlow {
  return new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: { user: address, pass: appPassword.replace(/\s+/g, "") },
    logger: false,
    socketTimeout: 30_000,
  });
}

/** Signs in once to prove the app password works, then stores it encrypted. */
export async function connectEmail(userId: string, address: string, appPassword: string): Promise<string | null> {
  const imap = client(address, appPassword);
  try {
    await imap.connect();
    await imap.logout();
  } catch {
    return "Gmail didn't accept that address and app password. Check both and try again.";
  }
  await sql(
    `insert into email_accounts (user_id, address, secret_encrypted, status, error, updated_at)
     values ($1, $2, $3, 'connected', null, now())
     on conflict (user_id) do update set address = excluded.address, secret_encrypted = excluded.secret_encrypted,
       status = 'connected', error = null, last_uid = 0, updated_at = now()`,
    [userId, address, encrypt(appPassword)],
  );
  return null;
}

export async function disconnectEmail(userId: string): Promise<void> {
  await sql("delete from email_accounts where user_id = $1", [userId]);
}

export interface EmailAccountView {
  address: string;
  status: string;
  error: string | null;
  lastSyncAt: string | null;
}

export async function getEmailAccount(userId: string): Promise<EmailAccountView | null> {
  const [row] = await sql<{ address: string; status: string; error: string | null; last_sync_at: Date | null }>(
    "select address, status, error, last_sync_at from email_accounts where user_id = $1",
    [userId],
  );
  return row
    ? { address: row.address, status: row.status, error: row.error, lastSyncAt: row.last_sync_at ? new Date(row.last_sync_at).toISOString() : null }
    : null;
}

const STATUS_FOR: Partial<Record<EmailCategory, string>> = {
  rejection: "rejected",
  interview: "interviewing",
  assessment: "interviewing",
  offer: "offer",
};

/** Reads new mail, files each message against an application, and moves application statuses on. */
export async function syncInbox(userId: string): Promise<{ added: number }> {
  const [account] = await sql<{ address: string; secret_encrypted: string; last_uid: string }>(
    "select address, secret_encrypted, last_uid from email_accounts where user_id = $1",
    [userId],
  );
  if (!account) return { added: 0 };
  const imap = client(account.address, decrypt(account.secret_encrypted));
  let added = 0;
  try {
    await imap.connect();
    const lock = await imap.getMailboxLock("INBOX");
    try {
      const lastUid = Number(account.last_uid);
      const uids = (
        (lastUid > 0
          ? await imap.search({ uid: `${lastUid + 1}:*` }, { uid: true })
          : await imap.search({ since: new Date(Date.now() - FIRST_SYNC_DAYS * 86_400_000) }, { uid: true })) || []
      )
        .filter((u) => u > lastUid)
        .slice(-MAX_PER_SYNC);
      const applications = await sql<{ job_key: string; company: string }>(
        "select job_key, company from applications where user_id = $1 and applied_at is not null order by applied_at desc",
        [userId],
      );
      const known = applications.map((a) => ({ jobKey: a.job_key, company: a.company }));
      let maxUid = lastUid;
      for (const uid of uids) {
        maxUid = Math.max(maxUid, uid);
        const message = await imap.fetchOne(String(uid), { source: true }, { uid: true });
        if (!message || !message.source) continue;
        const mail = await simpleParser(message.source);
        const from = mail.from?.value?.[0];
        const subject = (mail.subject ?? "").slice(0, 500);
        const body = (mail.text || htmlToText(typeof mail.html === "string" ? mail.html : "")).slice(0, 20_000);
        const category = classifyEmail(subject, body);
        const digestId = parseDigestTag(subject);
        const questionId = parseQuestionTag(subject);
        if (digestId || questionId) {
          // Only the inbox owner's own reply counts; LeoPad's outgoing question lands here too.
          if (isReply(subject) && from?.address?.toLowerCase() === account.address.toLowerCase()) {
            if (digestId) await answerFromDigestReply(userId, digestId, mail.text ?? body);
            else if (questionId) await answerFromReply(userId, questionId, mail.text ?? body);
          }
          continue;
        }
        const email = { fromAddress: from?.address ?? "", fromName: from?.name ?? "", subject, body };
        const jobKey = matchApplication(email, known);
        const rows = await sql(
          `insert into inbound_emails (id, user_id, message_id, from_address, from_name, subject, received_at, excerpt, category, code, job_key)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) on conflict (user_id, message_id) do nothing returning id`,
          [
            randomUUID(), userId, mail.messageId ?? `uid-${uid}`, email.fromAddress.slice(0, 300), email.fromName.slice(0, 300),
            subject, mail.date ?? new Date(), body.replace(/\s+/g, " ").slice(0, 600), category,
            category === "verification_code" ? extractCode(subject, body) : null, jobKey,
          ],
        );
        if (!rows.length) continue;
        added++;
        const status = STATUS_FOR[category];
        if (jobKey && status) {
          await sql(
            `update applications set status = $3, updated_at = now()
             where user_id = $1 and job_key = $2 and status not in ('offer', 'rejected')`,
            [userId, jobKey, status],
          );
        }
      }
      await sql("update email_accounts set last_uid = $2, last_sync_at = now(), status = 'connected', error = null where user_id = $1", [
        userId,
        maxUid,
      ]);
    } finally {
      lock.release();
    }
    await imap.logout();
  } catch {
    await sql("update email_accounts set status = 'error', error = $2, last_sync_at = now() where user_id = $1", [
      userId,
      "LeoPad couldn't read this inbox. If you changed the app password, connect it again.",
    ]);
  }
  return { added };
}

/** Waits for a verification code that arrived after `since`, syncing the inbox while it waits. */
export async function waitForCode(userId: string, since: Date, timeoutMs = 120_000): Promise<string | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await syncInbox(userId);
    const [row] = await sql<{ code: string }>(
      `select code from inbound_emails where user_id = $1 and category = 'verification_code' and code is not null
       and received_at >= $2 order by received_at desc limit 1`,
      [userId, new Date(since.getTime() - 60_000)],
    );
    if (row) return row.code;
    await new Promise((r) => setTimeout(r, 10_000));
  }
  return null;
}

export interface InboundView {
  id: string;
  fromName: string;
  fromAddress: string;
  subject: string;
  receivedAt: string;
  category: EmailCategory;
  jobKey: string | null;
  excerpt: string;
}

export async function recentEmails(userId: string, limit = 30): Promise<InboundView[]> {
  const rows = await sql<{
    id: string; from_name: string; from_address: string; subject: string; received_at: Date; category: EmailCategory;
    job_key: string | null; excerpt: string;
  }>(
    `select id, from_name, from_address, subject, received_at, category, job_key, excerpt from inbound_emails
     where user_id = $1 and category <> 'other' order by received_at desc limit $2`,
    [userId, limit],
  );
  return rows.map((r) => ({
    id: r.id, fromName: r.from_name, fromAddress: r.from_address, subject: r.subject,
    receivedAt: new Date(r.received_at).toISOString(), category: r.category, jobKey: r.job_key, excerpt: r.excerpt,
  }));
}
