import "server-only";
import type { Page } from "playwright-core";
import { createAnswerEngine } from "@/lib/answers/engine";
import { currentRoleStart, parseMonthYear } from "@/lib/answers/rules";
import { missingAnswers } from "@/lib/profile/application-profile";
import { recordQuestion } from "@/lib/answers/store";
import { getApplicationProfile } from "@/lib/profile/application-store";
import { findDuplicateSubmission, type Status } from "./applications";
import { browserAvailable, openBrowser } from "./browser";
import { sql } from "@/lib/core/db";
import { isLive, NOT_LIVE } from "@/lib/core/live";
import { waitForCode } from "@/lib/inbox/inbox";
import { acquireLock, releaseLock } from "@/lib/core/locks";
import { roleKey } from "@/lib/matching/match";
import { getProfile } from "@/lib/profile/store";
import { LIMITS, reserve } from "@/lib/core/quota";
import { recordBrowser } from "@/lib/core/usage";
import { markApplied, saveAttempt, type AttemptResult, type JobRow, type Mode } from "./attempts";
import { auditSubmission, recordProblems } from "./audit";
import { packageProblems } from "./checklist";
import { documentsFor } from "./documents";
import { getApplySettings } from "./settings";
import { sendAdapter } from "@/lib/apply/forms";
import { coverLetterPlaceOnSite } from "@/lib/apply/forms/places";
import { PAUSED_SOURCES } from "./form-sources";
import { conflictReason } from "./rules";
import { EMPLOYER_LIMIT, type FillResult } from "@/lib/apply/forms/types";
import { HOLD } from "./top";

/** A browser error in one line: what failed and, when Playwright says so, what it was waiting for. */
function browserError(e: unknown): string {
  if (!(e instanceof Error)) return "unknown error";
  const [first, ...rest] = e.message.split("\n");
  const waiting = rest.find((line) => line.includes("waiting for "))?.replace(/^[\s-]+/, "").trim();
  return `${first.slice(0, 200)}${waiting ? ` (${waiting.slice(0, 120)})` : ""}`;
}

/** The reason for an attempt that took more than one browser try because of a captcha. */
function afterRetries(result: FillResult, tries: number): string {
  if (result.status === "submitted") return `${result.reason} It went through on try ${tries}, after a captcha blocked the ${tries === 2 ? "first" : "earlier ones"}.`;
  return result.captcha ? `Tried ${tries} times. ${result.reason}` : result.reason;
}

/** How long one more browser try may take: opening the form, filling it and waiting for the outcome. */
const TRY_MS = 70_000;
/** How long an application may run when the caller sets no deadline; routes stop at 300 seconds. */
const RUN_MS = 250_000;

const held = (count: number) => `${count} ${count === 1 ? "question" : "questions"} only you can answer.`;

/**
 * Applies to one job for one user and records the attempt. In order: the safety checks, the form's
 * questions (answered before a browser opens, so a job that needs the user costs nothing), the
 * documents, then the browser fills and sends the form.
 */
export async function applyToJob(
  userId: string,
  jobKey: string,
  mode: Mode,
  options: { tailor?: boolean; deadline?: number } = {},
): Promise<AttemptResult> {
  /** When the work must be finished (epoch ms), so a retry isn't cut off by the route's time limit. */
  const deadline = options.deadline ?? Date.now() + RUN_MS;
  /** This job can't be applied to: recorded, so the queue leaves it alone for a while. */
  const skip = async (reason: string): Promise<AttemptResult> => {
    const id = await saveAttempt(userId, jobKey, mode, { status: "skipped", reason });
    return { id, status: "skipped", reason };
  };
  /** Something about the user stops every job, so nothing is held against this one. */
  const blocked = (reason: string): AttemptResult => ({ id: null, status: "skipped", reason, blocked: true });

  const adapter = sendAdapter(jobKey);
  if (mode === "submit" && !isLive()) return blocked(NOT_LIVE);
  if (mode === "submit") {
    const { haltedReason } = await getApplySettings(userId);
    if (haltedReason) return blocked(haltedReason);
  }
  if (!browserAvailable()) return blocked("The browser service isn't set up yet.");
  if (!adapter) return { id: null, status: "skipped", reason: PAUSED_SOURCES[jobKey.split(":")[0]] ?? "Auto-apply works on Greenhouse and Ashby jobs." };
  if (!(await acquireLock(`apply:${userId}`, 600))) return { ...blocked("Another application for you is already running."), busy: true };
  try {
    const [job] = await sql<JobRow>("select key, title, company, url, description, remote, location, active from jobs where key = $1", [jobKey]);
    if (!job || !job.active) return skip("The job is no longer listed.");
    const profile = await getApplicationProfile(userId);
    if (!profile) return blocked("Fill in your Settings first.");
    const missing = missingAnswers(profile);
    if (missing.length) return blocked(`Settings is missing: ${missing.join(", ")}.`);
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
    // An employer's cap on applications lasts weeks, so its other jobs aren't opened in the meantime.
    // Only a refusal the employer itself gave counts (it has a browser session), not the skips that followed it.
    const [capped] = mode === "submit" ? await sql<{ reason: string }>(
      `select t.reason from apply_attempts t join jobs j on j.key = t.job_key
       where t.user_id = $1 and lower(j.company) = lower($2) and t.mode = 'submit' and t.status = 'skipped' and t.browser_session is not null
         and left(t.reason, $3) = $4 and t.created_at > now() - make_interval(days => $5) order by t.created_at desc limit 1`,
      [userId, job.company, EMPLOYER_LIMIT.length, EMPLOYER_LIMIT, HOLD.employerLimitDays],
    ) : [];
    if (capped) return skip(capped.reason);

    const form = await adapter.questions(jobKey);
    if ("error" in form) return skip(form.error);
    const engine = await createAnswerEngine(userId, job, profile);
    const open = await engine.cover(form.questions);
    if (open.length) {
      if (mode === "dry_run") {
        const reason = `${held(open.length)} ${open.map((q) => `"${q.label.slice(0, 80)}"`).join(", ")}`;
        return { id: await saveAttempt(userId, jobKey, mode, { status: "needs_answers", reason }), status: "needs_answers", reason };
      }
      for (const q of open) await recordQuestion(userId, q.label, q.options, jobKey, job.company);
      const id = await saveAttempt(userId, jobKey, mode, {
        status: "needs_answers", reason: `${held(open.length)} LeoPad emailed them to you and added them under Settings, Answers.`,
      });
      return { id, status: "needs_answers", reason: "Some questions need your answers first. LeoPad emailed them to you." };
    }

    const focusRole = search?.targetTitles.find((t) => job.title.toLowerCase().includes(t.toLowerCase())) ?? job.title;
    const wantsTailoring = options.tailor ?? profile.documents.tailorResume;
    // A cover letter is written with the tailored resume, so it can only be asked for with tailoring on.
    const wantsCoverLetter = wantsTailoring && profile.documents.coverLetter;
    const docs = await documentsFor(userId, job, wantsTailoring, focusRole, deadline);
    if (!docs) return blocked("Upload your resume again in Settings so LeoPad has the PDF.");
    if ("error" in docs) {
      const reason = `LeoPad couldn't tailor your resume for this job, and it doesn't send the plain one while tailoring is on. ${docs.error}`;
      if (docs.forUser) return blocked(reason);
      return { id: await saveAttempt(userId, jobKey, mode, { status: "failed", reason }), status: "failed", reason };
    }
    // The checklist: the one gate every application passes before a browser opens. The steps above
    // already stop for each of these; this holds even if one of them is changed and stops doing so.
    const problems = packageProblems({
      jobKey,
      jobOpen: job.active,
      openQuestions: open.length,
      wantsTailoring,
      wantsCoverLetter,
      tailoredFor: docs.tailoredFor,
      resumeIsPdf: docs.resume.buffer.subarray(0, 4).toString("latin1") === "%PDF",
      coverLetterWritten: docs.coverLetter !== null,
    });
    if (problems.length) {
      const reason = `Not sent: the application wasn't complete. ${problems.join(" ")}`;
      return { id: await saveAttempt(userId, jobKey, mode, { status: "failed", reason }), status: "failed", reason };
    }
    // What the job board itself says about a place for a cover letter, apart from what the form
    // filler will find on the page. Asked only when a letter is to be sent.
    const letterPlace = wantsCoverLetter ? (await coverLetterPlaceOnSite(jobKey)) === true : false;
    const [{ resume_text: resumeText } = { resume_text: "" }] = await sql<{ resume_text: string }>(
      "select coalesce(resume_text, '') as resume_text from profiles where user_id = $1",
      [userId],
    );

    if (!(await reserve(userId, "browser"))) return blocked(`LeoPad has opened ${LIMITS.browser} application forms for you today. Try again tomorrow.`);
    // A captcha stops the form before it is sent, so trying again can't apply twice. Each try is a
    // new browser; retries go through a residential proxy, which captchas trust more than a
    // data-center address, and get a different address every time.
    const maxTries = mode === "submit" ? adapter.captcha?.tries ?? 2 : 1;
    let result: FillResult | null = null;
    let sessionId: string | null = null;
    let tries = 0;
    while (tries < maxTries) {
      if (tries > 0 && !(result?.captcha && Date.now() + TRY_MS < deadline && (await reserve(userId, "browser")))) break;
      const proxied = tries > 0 || Boolean(adapter.captcha?.proxyFirst);
      const openedAt = Date.now();
      const remote = await openBrowser({ proxies: proxied }).catch((e: unknown) => e as Error);
      if (remote instanceof Error) {
        if (result) break;
        const reason = `Couldn't start the browser: ${remote.message.slice(0, 200)}`;
        const id = await saveAttempt(userId, jobKey, mode, { status: "failed", reason });
        return { id, status: "failed", reason, usedBrowser: true };
      }
      tries++;
      sessionId = remote.sessionId;
      let page: Page | null = null;
      try {
        const context = remote.browser.contexts()[0] ?? (await remote.browser.newContext());
        page = context.pages()[0] ?? (await context.newPage());
        await page.setViewportSize({ width: 1280, height: 900 }).catch(() => undefined);
        result = await adapter.fill(page, jobKey, {
          profile,
          answer: engine.answer,
          currentStart: parseMonthYear(profile.background.currentStart) ?? currentRoleStart(resumeText),
          resume: docs.resume,
          coverLetter: wantsCoverLetter ? docs.coverLetter : null,
          coverLetterPlace: letterPlace,
          submit: mode === "submit",
          getCode: (since) => waitForCode(userId, since),
        });
      } catch (e) {
        // Keep a picture of where the page stopped; without one the failure can't be diagnosed.
        const screenshot = await page?.screenshot({ type: "jpeg", quality: 70, fullPage: true, timeout: 10_000 }).then((shot) => Buffer.from(shot), () => null) ?? null;
        result = { status: "failed", reason: `The browser step failed: ${browserError(e)}`, answers: [], unanswered: [], screenshot };
      } finally {
        await remote.close();
        await recordBrowser(userId, jobKey, openedAt, proxied);
      }
    }
    if (result && tries > 1) result = { ...result, reason: afterRetries(result, tries) };
    if (!result) throw new Error("unreachable");
    // A dry run only reports; it never leaves questions waiting on the user.
    if (mode === "submit") for (const q of result.unanswered) await recordQuestion(userId, q.label, q.options, jobKey, job.company);
    if (result.status === "submitted") {
      await markApplied(userId, job);
      // Questions this job left open were answered on the form, so they no longer wait on the user.
      await sql("delete from application_questions where user_id = $1 and first_job_key = $2 and answer is null", [userId, jobKey]);
    }
    const sent = (label: string) => result.answers.some((a) => a.label === label);
    // An employer's cap isn't a fault to try again soon: the job is set aside like any other that can't be applied to.
    const status = result.employerLimit ? "skipped" : result.status;
    const id = await saveAttempt(userId, jobKey, mode, {
      status,
      reason: result.reason,
      answers: result.answers.map((a) => (engine.writtenByAi(a.label) ? { ...a, label: `${a.label} (written by AI)` } : a)),
      screenshot: result.screenshot,
      session: sessionId,
      tailoredId: docs.tailoredId,
      coverLetterAttached: sent("Cover letter"),
      formScreenshot: result.formScreenshot ?? null,
      resumePdf: sent("Resume") ? docs.resume.buffer : null,
      coverLetterPdf: sent("Cover letter") ? docs.coverLetter?.buffer ?? null : null,
    });
    // The record check: a submission that went out incomplete pauses all sending. A completed dry
    // run gets the same check without consequences, which is how sending is cleared to resume.
    const expected = { wantsTailoring, wantsCoverLetter, coverLetterSlot: (result.coverLetterSlot ?? false) || letterPlace };
    const audit =
      mode === "submit" && result.status === "submitted" ? await auditSubmission(userId, jobKey, id, expected)
      : result.status === "dry_run" ? (await recordProblems(userId, id, expected)).problems
      : undefined;
    return { id, status, reason: result.reason, usedBrowser: true, ...(audit && { audit }) };
  } finally {
    await releaseLock(`apply:${userId}`);
  }
}
