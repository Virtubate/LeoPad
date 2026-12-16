import { createHash, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { recoverFromHalt } from "@/lib/apply/recover";
import { runScheduledStep } from "@/lib/apply/schedule";
import { notDisabled } from "@/lib/core/access";
import { sql } from "@/lib/core/db";
import { error } from "@/lib/core/http";
import { isLive } from "@/lib/core/live";
import { syncInbox } from "@/lib/inbox/inbox";
import { acquireLock, releaseLock } from "@/lib/core/locks";
import { runMaintenance } from "@/lib/core/maintenance";
import { sendQuestionEmails } from "@/lib/answers/notify";
import { discover } from "@/lib/agent/pipeline";

export const maxDuration = 300;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(given), digest(secret));
}

/** Finds and reviews new jobs for users with auto-apply on. */
async function runDiscover() {
  if (!(await acquireLock("cron:discover", 290))) return { skipped: "already running" };
  try {
    return await discover(200_000);
  } finally {
    await releaseLock("cron:discover");
  }
}

/** Syncs every inbox, emails new questions, tidies up, then sends at most one application (or, while sending is paused, checks whether it can resume). */
async function runApply() {
  if (!(await acquireLock("cron", 290))) return { skipped: "already running" };
  // Leaves room before maxDuration to record the attempt.
  const deadline = Date.now() + 275_000;
  try {
    const accounts = await sql<{ user_id: string }>(
      `select user_id from email_accounts
       where (status <> 'error' or last_sync_at < now() - interval '1 hour') and ${notDisabled("email_accounts.user_id")}`,
    );
    let synced = 0;
    let questionsEmailed = 0;
    for (const a of accounts) {
      await syncInbox(a.user_id).then(() => synced++, () => undefined);
      questionsEmailed += await sendQuestionEmails(a.user_id).catch(() => 0);
    }
    const maintenance = await runMaintenance().catch(() => null);
    // While sending is paused after an incomplete application, check whether it can resume. A check
    // that opened a browser used this run's time, so the next application goes out on the next run.
    const recovery = await recoverFromHalt(deadline).catch((e: unknown) => {
      console.error("self-check failed:", e instanceof Error ? e.message : e);
      return null;
    });
    const checked = recovery !== null && "usedBrowser" in recovery && recovery.usedBrowser;
    const step = checked ? { result: null, tried: 0 } : await runScheduledStep(deadline);
    return {
      ...maintenance,
      live: isLive(),
      synced,
      questionsEmailed,
      ...(recovery && recovery.state !== "none" && { selfCheck: recovery.state }),
      applied: step.result ? { status: step.result.status, reason: step.result.reason, tried: step.tried } : null,
    };
  } finally {
    await releaseLock("cron");
  }
}

/**
 * Schedulers like cron-job.org stop waiting after 30 seconds and switch off jobs that keep
 * "failing", so the work runs after the reply; `?wait=1` waits for it instead.
 */
async function run(request: Request) {
  if (!authorized(request)) return error(401, "Unauthorized.");
  const url = new URL(request.url);
  const task = url.searchParams.get("task") === "discover" ? "discover" : "apply";
  const work = async () => {
    try {
      const result = await (task === "discover" ? runDiscover() : runApply());
      console.log(`cron ${task}:`, JSON.stringify(result));
      return result;
    } catch (e) {
      console.error(`cron ${task} failed:`, e instanceof Error ? e.message : e);
      throw e;
    }
  };
  if (url.searchParams.get("wait") === "1") return Response.json(await work());
  after(() => work().catch(() => undefined));
  return Response.json({ started: task }, { status: 202 });
}

export const GET = run;
export const POST = run;
