import "server-only";
import { randomUUID } from "node:crypto";
import { missingAnswers, questionKey } from "../application-profile";
import { currentRoleStart, parseMonthYear } from "../answers";
import { getApplicationProfile, recordQuestion, savedAnswers } from "../application-store";
import { findDuplicateSubmission, type Status } from "../applications";
import { browserAvailable, openBrowser } from "../browser";
import { sql } from "../db";
import { waitForCode } from "../inbox";
import { answerQuestions, draftAnswers } from "../drafting";
import { acquireLock, releaseLock } from "../locks";
import { roleKey } from "../match";
import { getProfile } from "../profiles-store";
import { LIMITS, reserve } from "../quota";
import { renderCoverLetterPdf, renderResumePdf } from "../resume-pdf";
import { tailorForJob } from "../tailoring";
import { FORM_SOURCES, formSource } from "../form-sources";
import { fillForm, precheckForm } from "./forms";
import type { FillResult } from "./greenhouse";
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
  userId: string,
  jobKey: string,
  mode: Mode,
  result: AttemptResult & {
    answers?: unknown; screenshot?: Buffer | null; session?: string | null; tailoredId?: string | null; coverLetterAttached?: boolean;
    formScreenshot?: Buffer | null; resumePdf?: Buffer | null; coverLetterPdf?: Buffer | null;
  },
): Promise<string> {
  const id = randomUUID();
  await sql(
    `insert into apply_attempts (id, user_id, job_key, mode, status, reason, answers, screenshot, browser_session,
                                 tailored_document_id, cover_letter_attached, form_screenshot, resume_pdf, cover_letter_pdf,
                                 finished_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, now())`,
    [
      id, userId, jobKey, mode, result.status, result.reason, JSON.stringify(result.answers ?? []), result.screenshot ?? null,
      result.session ?? null, result.tailoredId ?? null, result.coverLetterAttached ?? false,
      result.formScreenshot ?? null, result.resumePdf ?? null, result.coverLetterPdf ?? null,
    ],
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

interface Documents {
  resume: { name: string; buffer: Buffer };
  coverLetter: { name: string; buffer: Buffer } | null;
  tailoredId: string | null;
}

/** A freshly tailored resume and cover letter when tailoring is on and works, otherwise the uploaded resume. */
async function documentsFor(userId: string, job: JobRow, tailor: boolean, focusRole: string): Promise<Documents | null> {
  const [row] = await sql<{ resume_pdf: Buffer | null; data: { fullName?: string } }>(
    "select resume_pdf, data from profiles where user_id = $1",
    [userId],
  );
  const fullName = row?.data?.fullName ?? "";
  const name = (fullName || "Resume").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (tailor) {
    const result = await tailorForJob(userId, job.key, focusRole);
    if (result.ok) {
      return {
        resume: { name: `${name}_Resume.pdf`, buffer: Buffer.from(await renderResumePdf(fullName, result.doc)) },
        coverLetter: result.doc.coverLetter.trim()
          ? { name: `${name}_Cover_Letter.pdf`, buffer: Buffer.from(await renderCoverLetterPdf(fullName, result.doc)) }
          : null,
        tailoredId: result.id,
      };
    }
  }
  return row?.resume_pdf ? { resume: { name: `${name}_Resume.pdf`, buffer: Buffer.from(row.resume_pdf) }, coverLetter: null, tailoredId: null } : null;
}

/** Applies to one job for one user, after every safety check. Records the attempt either way. */
export async function applyToJob(
  userId: string,
  jobKey: string,
  mode: Mode,
  options: { tailor?: boolean } = {},
): Promise<AttemptResult> {
  const skip = async (reason: string): Promise<AttemptResult> => {
    const id = await saveAttempt(userId, jobKey, mode, { id: null, status: "skipped", reason });
    return { id, status: "skipped", reason };
  };
  if (!browserAvailable()) return { id: null, status: "skipped", reason: "The browser service isn't set up yet." };
  if (!formSource(jobKey)) return { id: null, status: "skipped", reason: "Auto-apply works on Greenhouse, Ashby and Lever jobs." };
  if (!(await acquireLock(`apply:${userId}`, 600))) {
    return { id: null, status: "skipped", reason: "Another application for you is already running." };
  }
  try {
    const [job] = await sql<JobRow>("select key, title, company, url, description, remote, location, active from jobs where key = $1", [jobKey]);
    if (!job || !job.active) return skip("The job is no longer listed.");
    const profile = await getApplicationProfile(userId);
    if (!profile) return skip("Fill in your Settings first.");
    const missing = missingAnswers(profile);
    if (missing.length) return skip(`Settings is missing: ${missing.join(", ")}.`);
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
    const pre = await precheckForm(jobKey, profile, answers, job.company);
    if ("error" in pre) return skip(pre.error);
    const openEnded = pre.unanswered.filter((q) => !q.options.length).map((q) => q.label);
    const drafted = await draftAnswers(userId, job, profile, openEnded);
    for (const [label, text] of drafted) answers.set(questionKey(label), text);
    const picked = await answerQuestions(userId, job, profile, pre.unanswered.filter((q) => !drafted.has(q.label)));
    for (const [label, text] of picked) {
      answers.set(questionKey(label), text);
      drafted.set(label, text);
    }
    const unanswered = pre.unanswered.filter((q) => !drafted.has(q.label));
    if (unanswered.length) {
      for (const q of unanswered) await recordQuestion(userId, q.label, q.options, jobKey, job.company);
      const id = await saveAttempt(userId, jobKey, mode, {
        id: null, status: "needs_answers", reason: `${unanswered.length} questions your answers don't cover. LeoPad emailed them to you and added them under Settings, Answers.`,
      });
      return { id, status: "needs_answers", reason: "Some questions need your answers first. LeoPad emailed them to you." };
    }
    const aiWritten = new Set([...drafted.keys()].map(questionKey));

    const focusRole = search?.targetTitles.find((t) => job.title.toLowerCase().includes(t.toLowerCase())) ?? job.title;
    const docs = await documentsFor(userId, job, options.tailor ?? profile.documents.tailorResume, focusRole);
    if (!docs) return skip("Upload your resume again in Settings so LeoPad has the PDF.");
    const [{ resume_text: resumeText } = { resume_text: "" }] = await sql<{ resume_text: string }>(
      "select coalesce(resume_text, '') as resume_text from profiles where user_id = $1",
      [userId],
    );

    if (!(await reserve(userId, "browser"))) return skip(`LeoPad has opened ${LIMITS.browser} application forms for you today. Try again tomorrow.`);
    // A captcha stops the form before it is sent, so one more try can't apply twice. The retry
    // goes through a residential proxy, which captchas trust more than a data-center address.
    let result: FillResult | null = null;
    let sessionId: string | null = null;
    for (const retry of [false, true]) {
      if (retry && !(result?.captcha && mode === "submit" && (await reserve(userId, "browser")))) break;
      const remote = await openBrowser({ proxies: retry }).catch((e: unknown) => e as Error);
      if (remote instanceof Error) {
        if (result) break;
        const reason = `Couldn't start the browser: ${remote.message.slice(0, 200)}`;
        const id = await saveAttempt(userId, jobKey, mode, { id: null, status: "failed", reason });
        return { id, status: "failed", reason };
      }
      sessionId = remote.sessionId;
      try {
        const context = remote.browser.contexts()[0] ?? (await remote.browser.newContext());
        const page = context.pages()[0] ?? (await context.newPage());
        await page.setViewportSize({ width: 1280, height: 900 }).catch(() => undefined);
        result = await fillForm(page, jobKey, {
          profile,
          savedAnswers: answers,
          company: job.company,
          currentStart: parseMonthYear(profile.background.currentStart) ?? currentRoleStart(resumeText),
          resume: docs.resume,
          coverLetter: profile.documents.coverLetter ? docs.coverLetter : null,
          submit: mode === "submit",
          getCode: (since) => waitForCode(userId, since),
        });
      } catch (e) {
        result = { status: "failed", reason: `The browser step failed: ${e instanceof Error ? e.message.split("\n")[0].slice(0, 200) : "unknown error"}`, answers: [], unanswered: [], screenshot: null };
      } finally {
        await remote.close();
      }
      if (retry) {
        result = {
          ...result,
          reason: result.status === "submitted"
            ? `${result.reason} It went through on a second try, after a captcha blocked the first.`
            : result.captcha ? `${result.reason.replace(/\.?$/, "")} (on both tries).` : result.reason,
        };
      }
    }
    if (!result) throw new Error("unreachable");
    for (const q of result.unanswered) await recordQuestion(userId, q.label, q.options, jobKey, job.company);
    if (result.status === "submitted") {
      await markApplied(userId, job);
      // Questions this job left open were answered on the form, so they no longer wait on the user.
      await sql("delete from application_questions where user_id = $1 and first_job_key = $2 and answer is null", [userId, jobKey]);
    }
    const filled = result.answers.map((a) => (aiWritten.has(questionKey(a.label)) ? { ...a, label: `${a.label} (written by AI)` } : a));
    const id = await saveAttempt(userId, jobKey, mode, {
      id: null, status: result.status, reason: result.reason, answers: filled, screenshot: result.screenshot, session: sessionId,
      tailoredId: docs.tailoredId,
      coverLetterAttached: result.answers.some((a) => a.label === "Cover letter"),
      formScreenshot: result.formScreenshot ?? null,
      resumePdf: result.answers.some((a) => a.label === "Resume") ? docs.resume.buffer : null,
      coverLetterPdf: result.answers.some((a) => a.label === "Cover letter") ? docs.coverLetter?.buffer ?? null : null,
    });
    return { id, status: result.status, reason: result.reason };
  } finally {
    await releaseLock(`apply:${userId}`);
  }
}

/** The best job auto-apply should try next for a user, or null. */
export async function nextJob(userId: string, minVerdict: string): Promise<string | null> {
  return (await upNext(userId, minVerdict, 1))[0]?.jobKey ?? null;
}

/** The jobs auto-apply will try next, best fit first. */
export async function upNext(
  userId: string,
  minVerdict: string,
  limit: number,
): Promise<{ jobKey: string; title: string; company: string; verdict: string; score: number; pinned: boolean }[]> {
  const verdicts = minVerdict === "strong" ? ["strong"] : ["strong", "good"];
  const rows = await sql<{ job_key: string; title: string; company: string; verdict: string; score: number; pinned: boolean }>(
    `select f.job_key, j.title, j.company, f.verdict, f.score, f.pinned_at is not null as pinned from job_fits f
     join jobs j on j.key = f.job_key and j.active and j.source = any($4::text[])
     left join applications a on a.user_id = f.user_id and a.job_key = f.job_key
     left join apply_settings s on s.user_id = f.user_id
     where f.user_id = $1 and f.verdict = any($2::text[])
       and not exists (select 1 from unnest(coalesce(s.skip_companies, '{}')) c where lower(j.company) = lower(c))
       and (a.status is null or a.status = 'saved')
       and not exists (select 1 from apply_attempts t where t.user_id = f.user_id and t.job_key = f.job_key
                       and ((t.status = 'skipped' and t.created_at > now() - interval '7 days')
                         or (t.status = 'failed' and t.created_at > now() - interval '3 days')
                         or (t.status = 'needs_answers' and t.created_at > greatest(
                               now() - interval '6 hours',
                               coalesce((select max(q.answered_at) from application_questions q where q.user_id = f.user_id), 'epoch'),
                               coalesce((select p.updated_at from application_profiles p where p.user_id = f.user_id), 'epoch')))))
     order by f.pinned_at desc nulls last, f.score desc limit $3`,
    [userId, verdicts, limit, [...FORM_SOURCES]],
  );
  return rows.map((r) => ({ jobKey: r.job_key, title: r.title, company: r.company, verdict: r.verdict, score: r.score, pinned: r.pinned }));
}

/** One scheduled step: the user who waited longest gets one application. */
export async function runScheduledStep(): Promise<{ userId: string | null; result: AttemptResult | null }> {
  const users = await sql<{ user_id: string; daily_limit: number; min_verdict: string }>(
    `select s.user_id, s.daily_limit, s.min_verdict from apply_settings s
     join application_profiles p on p.user_id = s.user_id and p.complete
     where s.enabled and (s.paused_until is null or s.paused_until <= now())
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
