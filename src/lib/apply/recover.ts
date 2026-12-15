import "server-only";
import { sql } from "@/lib/core/db";
import { codeVersion } from "@/lib/core/version";
import { upNext } from "./queue";
import { applyToJob } from "./run";
import { getApplySettings, resumeSending } from "./settings";

/** After a check finds the problem still there, how long until the next one. */
const CHECK_EVERY_MS = 60 * 60 * 1000;
/** How many checks may find the problem still there on one release before waiting for the next release. */
const MAX_CHECKS = 4;
/** How many checks in a row may end without a verdict (a captcha, a page that won't load) before they slow down to hourly. */
const QUICK_TRIES = 4;
/** Room a test fill needs before the caller's deadline. */
const FILL_MS = 150_000;

interface Halt {
  id: string;
  user_id: string;
  job_key: string;
  reason: string;
  version: string;
  created_at: Date;
  check_version: string | null;
  checks: number;
  tries: number;
  checked_at: Date | null;
  check_conclusive: boolean | null;
  check_note: string | null;
}

/** What the app shows about a pause: what was checked last, and whether it now waits for a fix. */
export interface HaltView {
  since: string;
  checkedAt: string | null;
  /** The last check reached a verdict (and found the problem still there). */
  checkConclusive: boolean;
  checkNote: string | null;
  /** The checks on this release are used up; the next one runs after a new release. */
  waitingForFix: boolean;
}

async function openHalt(): Promise<Halt | null> {
  const [halt] = await sql<Halt>(
    `select id, user_id, job_key, reason, version, created_at, check_version, checks, tries, checked_at, check_conclusive, check_note
     from sending_halts where cleared_at is null order by created_at desc limit 1`,
  );
  return halt ?? null;
}

/**
 * A release gets one chance to resume itself. If it resumed after a clean check and then sent
 * another incomplete application, its checks can't be trusted, so it waits for the next release.
 * It also waits once its checks have found the problem still there `MAX_CHECKS` times.
 */
async function waitsForFix(halt: Halt, version: string): Promise<boolean> {
  if (halt.check_version === version && halt.checks >= MAX_CHECKS) return true;
  if (halt.version !== version) return false;
  const [row] = await sql<{ n: number }>("select count(*)::int as n from sending_halts where cleared_version = $1", [version]);
  return (row?.n ?? 0) > 0;
}

function due(halt: Halt, version: string): boolean {
  if (halt.check_version !== version || !halt.checked_at) return true;
  if (halt.check_conclusive === false && halt.tries < QUICK_TRIES) return true;
  return Date.now() - new Date(halt.checked_at).getTime() >= CHECK_EVERY_MS;
}

/** The pause as the app shows it, or null when sending isn't paused. */
export async function haltView(): Promise<HaltView | null> {
  const halt = await openHalt();
  if (!halt) return null;
  const version = codeVersion();
  const current = halt.check_version === version;
  return {
    since: new Date(halt.created_at).toISOString(),
    checkedAt: current && halt.checked_at ? new Date(halt.checked_at).toISOString() : null,
    checkConclusive: current && halt.check_conclusive === true,
    checkNote: current ? halt.check_note : null,
    waitingForFix: await waitsForFix(halt, version),
  };
}

export type Recovery =
  | { state: "none" | "not_due" | "waiting_for_fix" }
  | { state: "resumed" | "still_wrong" | "inconclusive"; note: string; usedBrowser: boolean };

/**
 * The self-check that follows a pause, so nobody has to resume sending by hand. It fills a form
 * again as a dry run (nothing is submitted): first the job whose application went out incomplete,
 * since that reproduces the problem best, then the next jobs in the queue. The stored record of
 * that fill gets the watchdog's own check. Complete: sending resumes for everyone. Still wrong:
 * sending stays paused and the check repeats hourly, and again after each release. A fill that
 * doesn't finish (a captcha, a closed job) proves nothing either way and is tried again.
 */
export async function recoverFromHalt(deadline = Date.now() + 250_000): Promise<Recovery> {
  const halt = await openHalt();
  if (!halt) {
    // A pause always has its record. Should one be missing, nothing would ever clear the pause.
    await sql("update apply_settings set halted_reason = null, halted_at = null where halted_reason is not null");
    return { state: "none" };
  }
  const version = codeVersion();
  if (await waitsForFix(halt, version)) return { state: "waiting_for_fix" };
  if (!due(halt, version)) return { state: "not_due" };

  const { minVerdict } = await getApplySettings(halt.user_id);
  const queued = await upNext(halt.user_id, minVerdict, 3);
  const candidates = [...new Set([halt.job_key, ...queued.map((j) => j.jobKey)])];
  let verdict: string[] | null = null;
  let note = "There was no form to test on.";
  let usedBrowser = false;
  for (const jobKey of candidates) {
    if (usedBrowser && Date.now() + FILL_MS > deadline) break;
    const result = await applyToJob(halt.user_id, jobKey, "dry_run", { deadline }).catch((e: unknown) => ({
      status: "failed" as const, reason: e instanceof Error ? e.message : String(e), usedBrowser: false, blocked: false, audit: undefined,
    }));
    usedBrowser ||= Boolean(result.usedBrowser);
    if (result.status === "dry_run" && result.audit) {
      verdict = result.audit;
      break;
    }
    note = result.reason.slice(0, 300);
    // Something about the user's setup stops every job, so the other candidates would end the same way.
    if (result.blocked) break;
  }

  if (verdict && !verdict.length) {
    const cleared = "A test fill of the form came back complete.";
    await resumeSending(cleared);
    console.log("self-check: sending resumed");
    return { state: "resumed", note: cleared, usedBrowser };
  }
  const sameRelease = halt.check_version === version;
  const checks = (sameRelease ? halt.checks : 0) + (verdict ? 1 : 0);
  const tries = verdict ? 0 : (sameRelease ? halt.tries : 0) + 1;
  if (verdict) note = `On a test fill, ${verdict.join("; ")}.`;
  await sql(
    "update sending_halts set check_version = $2, checks = $3, tries = $4, checked_at = now(), check_conclusive = $5, check_note = $6 where id = $1",
    [halt.id, version, checks, tries, verdict !== null, note],
  );
  console.error(`self-check: ${verdict ? "still wrong" : "no verdict"}: ${note}`);
  return { state: verdict ? "still_wrong" : "inconclusive", note, usedBrowser };
}
