import "server-only";
import { randomUUID } from "node:crypto";
import { missingAnswers } from "../application-profile";
import { getApplicationProfile, recordQuestion, savedAnswers } from "../application-store";
import { findDuplicateSubmission, type Status } from "../applications";
import { browserAvailable, openBrowser } from "../browser";
import { sql } from "../db";
import { waitForCode } from "../inbox";
import { acquireLock, releaseLock } from "../locks";
import { roleKey } from "../match";
import { getProfile } from "../profiles-store";
import { LIMITS, reserve } from "../quota";
import { renderResumePdf } from "../resume-pdf";
import { tailorForJob } from "../tailoring";
import { applyGreenhouse, greenhouseIds, precheckGreenhouse, type FillResult } from "./greenhouse";
import { conflictReason } from "./rules";

export type Mode = "dry_run" | "submit";

export interface AttemptResult {
  id: string | null;
  status: FillResult["status"] | "skipped";
  reason: string;
}

interface JobRow {
  key: string;
  title: string;
  company: string;
  url: string;
  description: string;
  remote: boolean;
  location: string;
  active: boolean;
}

async function saveAttempt(
  userId: string, jobKey: string, mode: Mode, result: AttemptResult & { answers?: unknown; screenshot?: Buffer | null; session?: string | null },
): Promise<string> {
  const id = randomUUID();
  await sql(
    `insert into apply_attempts (id, user_id, job_key, mode, status, reason, answers, screenshot, browser_session, finished_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())`,
    [id, userId, jobKey, mode, result.status, result.reason, JSON.stringify(result.answers ?? []), result.screenshot ?? null, result.session ?? null],
  );
  return id;
}

async function markApplied(userId: string, job: JobRow): Promise<void> {
  await sql(
    `insert into applications (id, user_id, job_key, company, title, role_key, url, status, notes, applied_at)
     values ($1, $2, $3, $4, $5, $6, $7, 'applied', 'Applied automatically by LeoPad.', now())
     on conflict (user_id, job_key) do update set status = 'applied', applied_at = coalesce(applications.applied_at, now()),
       notes = case when applications.notes = '' then 'Applied automatically by LeoPad.' else applications.notes end, updated_at = now()`,
    [randomUUID(), userId, job.key, job.company, job.title, roleKey(job.company, job.title), job.url],
  );
}

async function resumeFor(userId: string, job: JobRow, tailor: boolean, focusRole: string): Promise<{ name: string; buffer: Buffer } | null> {
  const [row] = await sql<{ resume_pdf: Buffer | null; data: { fullName?: string } }>(
    "select resume_pdf, data from profiles where user_id = $1",
    [userId],
  );
  const name = (row?.data?.fullName || "Resume").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (tailor) {
    const result = await tailorForJob(userId, job.key, focusRole);
    if (result.ok) return { name: `${name}_Resume.pdf`, buffer: Buffer.from(await renderResumePdf(row?.data?.fullName ?? "", result.doc)) };
  }
  return row?.resume_pdf ? { name: `${name}_Resume.pdf`, buffer: Buffer.from(row.resume_pdf) } : null;
}

/** Applies to one job for one user, after every safety check. Records the attempt either way. */
export async function applyToJob(userId: string, jobKey: string, mode: Mode): Promise<AttemptResult> {
  const skip = async (reason: string): Promise<AttemptResult> => {
    const id = await saveAttempt(userId, jobKey, mode, { id: null, status: "skipped", reason });
    return { id, status: "skipped", reason };
  };
  if (!browserAvailable()) return { id: null, status: "skipped", reason: "The browser service isn't set up yet." };
  if (!greenhouseIds(jobKey)) return { id: null, status: "skipped", reason: "Auto-apply works on Greenhouse jobs for now." };
  if (!(await acquireLock(`apply:${userId}`, 300))) {
    return { id: null, status: "skipped", reason: "Another application for you is already running." };
  }
  try {
    const [job] = await sql<JobRow>("select key, title, company, url, description, remote, location, active from jobs where key = $1", [jobKey]);
    if (!job || !job.active) return skip("The job is no longer listed.");
    const profile = await getApplicationProfile(userId);
    if (!profile) return skip("Fill in your Answers page first.");
    const missing = missingAnswers(profile);
    if (missing.length) return skip(`Your Answers page is missing: ${missing.join(", ")}.`);
    const search = (await getProfile(userId))?.profile;

    const existing = await sql<{ job_key: string; role_key: string; status: Status; applied_at: Date | null }>(
      "select job_key, role_key, status, applied_at from applications where user_id = $1",
      [userId],
    );
    const here = existing.find((e) => e.job_key === jobKey);
    if (mode === "submit" && here?.applied_at) return skip("You already applied to this job.");
    if (mode === "submit" && here?.status === "skipped") return skip("You skipped this job.");
    const duplicate = findDuplicateSubmission(
      existing.map((e) => ({ jobKey: e.job_key, roleKey: e.role_key, status: e.status, appliedAt: e.applied_at ? new Date(e.applied_at) : null })),
      jobKey,
      roleKey(job.company, job.title),
    );
    if (mode === "submit" && duplicate) return skip("You already applied to this role under another posting.");
    const conflict = conflictReason(job, profile, search?.needsSponsorship ?? false);
    if (conflict) return skip(conflict);

    const answers = await savedAnswers(userId);
    const pre = await precheckGreenhouse(jobKey, profile, answers);
    if ("error" in pre) return skip(pre.error);
    if (pre.unanswered.length) {
      for (const q of pre.unanswered) await recordQuestion(userId, q.label, q.options, jobKey);
      const id = await saveAttempt(userId, jobKey, mode, {
        id: null, status: "needs_answers", reason: `${pre.unanswered.length} questions your answers don't cover. They're on your Answers page.`,
      });
      return { id, status: "needs_answers", reason: "Some questions need your answers first. They're on your Answers page." };
    }

    const focusRole = search?.targetTitles.find((t) => job.title.toLowerCase().includes(t.toLowerCase())) ?? job.title;
    const resume = await resumeFor(userId, job, profile.documents.tailorResume, focusRole);
    if (!resume) return skip("Upload your resume again on the Profile page so LeoPad has the PDF.");

    if (!(await reserve(userId, "browser"))) return skip(`LeoPad has opened ${LIMITS.browser} application forms for you today. Try again tomorrow.`);
    const remote = await openBrowser().catch((e: unknown) => e as Error);
    if (remote instanceof Error) {
      const reason = `Couldn't start the browser: ${remote.message.slice(0, 200)}`;
      const id = await saveAttempt(userId, jobKey, mode, { id: null, status: "failed", reason });
      return { id, status: "failed", reason };
    }
    let result: FillResult;
    try {
      const context = remote.browser.contexts()[0] ?? (await remote.browser.newContext());
      const page = context.pages()[0] ?? (await context.newPage());
      await page.setViewportSize({ width: 1280, height: 900 }).catch(() => undefined);
      result = await applyGreenhouse(page, jobKey, {
        profile,
        savedAnswers: answers,
        resume,
        submit: mode === "submit",
        getCode: (since) => waitForCode(userId, since),
      });
    } catch (e) {
      result = { status: "failed", reason: `The browser step failed: ${e instanceof Error ? e.message.split("\n")[0].slice(0, 200) : "unknown error"}`, answers: [], unanswered: [], screenshot: null };
    } finally {
      await remote.close();
    }
    for (const q of result.unanswered) await recordQuestion(userId, q.label, q.options, jobKey);
    if (result.status === "submitted") await markApplied(userId, job);
    const id = await saveAttempt(userId, jobKey, mode, {
      id: null, status: result.status, reason: result.reason, answers: result.answers, screenshot: result.screenshot, session: remote.sessionId,
    });
    return { id, status: result.status, reason: result.reason };
  } finally {
    await releaseLock(`apply:${userId}`);
  }
}

/** The best job auto-apply should try next for a user, or null. */
export async function nextJob(userId: string, minVerdict: string): Promise<string | null> {
  const verdicts = minVerdict === "strong" ? ["strong"] : ["strong", "good"];
  const [row] = await sql<{ job_key: string }>(
    `select f.job_key from job_fits f
     join jobs j on j.key = f.job_key and j.active and j.source = 'greenhouse'
     left join applications a on a.user_id = f.user_id and a.job_key = f.job_key
     where f.user_id = $1 and f.verdict = any($2::text[])
       and (a.status is null or a.status = 'saved')
       and not exists (select 1 from apply_attempts t where t.user_id = f.user_id and t.job_key = f.job_key
                       and ((t.status = 'skipped' and t.created_at > now() - interval '7 days')
                         or (t.status = 'failed' and t.created_at > now() - interval '3 days')
                         or (t.status = 'needs_answers' and t.created_at > greatest(
                               coalesce((select max(q.answered_at) from application_questions q where q.user_id = f.user_id), 'epoch'),
                               coalesce((select p.updated_at from application_profiles p where p.user_id = f.user_id), 'epoch')))))
     order by f.score desc limit 1`,
    [userId, verdicts],
  );
  return row?.job_key ?? null;
}

/** One scheduled step: the user who waited longest gets one application. */
export async function runScheduledStep(): Promise<{ userId: string | null; result: AttemptResult | null }> {
  const users = await sql<{ user_id: string; daily_limit: number; min_verdict: string }>(
    `select s.user_id, s.daily_limit, s.min_verdict from apply_settings s
     join application_profiles p on p.user_id = s.user_id and p.complete
     where s.enabled
       and (select count(*) from apply_attempts t where t.user_id = s.user_id and t.mode = 'submit'
            and t.status = 'submitted' and t.created_at > now() - interval '1 day') < s.daily_limit
     order by (select max(created_at) from apply_attempts t where t.user_id = s.user_id) asc nulls first`,
  );
  for (const user of users) {
    const jobKey = await nextJob(user.user_id, user.min_verdict);
    if (!jobKey) continue;
    return { userId: user.user_id, result: await applyToJob(user.user_id, jobKey, "submit") };
  }
  return { userId: null, result: null };
}
