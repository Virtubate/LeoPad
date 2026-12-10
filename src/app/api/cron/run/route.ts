import { createHash, timingSafeEqual } from "node:crypto";
import { runScheduledStep } from "@/lib/autoapply/run";
import { sql } from "@/lib/db";
import { error } from "@/lib/http";
import { syncInbox } from "@/lib/inbox";
import { acquireLock, releaseLock } from "@/lib/locks";

export const maxDuration = 300;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(given), digest(secret));
}

/** Called by an outside scheduler: syncs every inbox, then sends at most one application. */
async function run(request: Request) {
  if (!authorized(request)) return error(401, "Unauthorized.");
  if (!(await acquireLock("cron", 290))) return Response.json({ skipped: "already running" });
  try {
    const accounts = await sql<{ user_id: string }>(
      "select user_id from email_accounts where status <> 'error' or last_sync_at < now() - interval '1 hour'",
    );
    let synced = 0;
    for (const a of accounts) {
      await syncInbox(a.user_id).then(() => synced++, () => undefined);
    }
    const step = await runScheduledStep();
    return Response.json({ synced, applied: step.result ? { status: step.result.status, reason: step.result.reason } : null });
  } finally {
    await releaseLock("cron");
  }
}

export const GET = run;
export const POST = run;
