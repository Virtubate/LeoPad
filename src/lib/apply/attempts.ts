import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "@/lib/core/db";
import { roleKey } from "@/lib/matching/match";
import type { FillResult } from "@/lib/apply/forms/types";

export type Mode = "dry_run" | "submit";

export interface AttemptResult {
  id: string | null;
  status: FillResult["status"] | "skipped";
  reason: string;
  /** Whether a browser was opened. An attempt that ended before that cost little time. */
  usedBrowser?: boolean;
  /** Stopped by something about the user (settings, a daily allowance), not about this job. */
  blocked?: boolean;
}

export interface JobRow {
  key: string;
  title: string;
  company: string;
  url: string;
  description: string;
  remote: boolean;
  location: string;
  active: boolean;
}

/** Records one attempt at a job with its proof (answers, screenshots, the documents sent). Returns its id. */
export async function saveAttempt(
  userId: string,
  jobKey: string,
  mode: Mode,
  result: Pick<AttemptResult, "status" | "reason"> & {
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

/** Puts a submitted job on the Applications page as applied. */
export async function markApplied(userId: string, job: JobRow): Promise<void> {
  await sql(
    `insert into applications (id, user_id, job_key, company, title, role_key, url, status, notes, applied_at)
     values ($1, $2, $3, $4, $5, $6, $7, 'applied', 'Applied automatically by LeoPad.', now())
     on conflict (user_id, job_key) do update set status = 'applied', applied_at = coalesce(applications.applied_at, now()),
       notes = case when applications.notes = '' then 'Applied automatically by LeoPad.' else applications.notes end, updated_at = now()`,
    [randomUUID(), userId, job.key, job.company, job.title, roleKey(job.company, job.title), job.url],
  );
}
