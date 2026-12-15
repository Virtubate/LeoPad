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
  /** Blocked only because another application for this user is running; it clears by itself. */
  busy?: boolean;
  /** What the record check found for a submission or a completed dry run; empty when it is complete. */
  audit?: string[];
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

export interface AttemptView {
  id: string;
  jobKey: string;
  title: string;
  company: string;
  url: string;
  mode: string;
  status: string;
  reason: string;
  answers: { label: string; value: string }[];
  hasScreenshot: boolean;
  hasFormScreenshot: boolean;
  hasResume: boolean;
  hasCoverLetter: boolean;
  /** What tailoring changed in the resume that was sent, or null when the original went out. */
  tailoring: Tailoring | null;
  createdAt: string;
}

export interface Tailoring {
  changes: string[];
  edits: { where: string; before: string; after: string }[];
  keywords?: { term: string; covered: boolean }[];
  missing?: string[];
}

export type ProofKind = "confirmation" | "form" | "resume" | "cover-letter";

const PROOF_COLUMN: Record<ProofKind, string> = {
  confirmation: "screenshot",
  form: "form_screenshot",
  resume: "resume_pdf",
  "cover-letter": "cover_letter_pdf",
};

/** One stored proof file of an attempt: a screenshot or a PDF that was uploaded. */
export async function attemptProof(userId: string, id: string, kind: ProofKind): Promise<Buffer | null> {
  const [row] = await sql<{ file: Buffer | null }>(
    `select ${PROOF_COLUMN[kind]} as file from apply_attempts where id = $1 and user_id = $2`,
    [id, userId],
  );
  return row?.file ? Buffer.from(row.file) : null;
}

export async function listAttempts(userId: string, limit = 40): Promise<AttemptView[]> {
  const rows = await sql<{
    id: string; job_key: string; title: string | null; company: string | null; url: string | null; mode: string; status: string;
    reason: string; answers: { label: string; value: string }[] | null; has_screenshot: boolean; created_at: Date;
    has_form: boolean; has_resume: boolean; has_cover: boolean; tailoring: Tailoring | null;
  }>(
    `select t.id, t.job_key, j.title, j.company, j.url, t.mode, t.status, t.reason, t.answers,
            t.screenshot is not null as has_screenshot, t.created_at, t.form_screenshot is not null as has_form,
            coalesce(length(t.resume_pdf), 0) > 0 as has_resume, coalesce(length(t.cover_letter_pdf), 0) > 0 as has_cover,
            case when d.id is not null then jsonb_build_object('changes', coalesce(d.content->'changes', '[]'), 'edits', coalesce(d.content->'edits', '[]'),
                'keywords', coalesce(d.content->'keywords', '[]'), 'missing', coalesce(d.content->'missing', '[]')) end as tailoring
     from apply_attempts t left join jobs j on j.key = t.job_key
     left join tailored_documents d on d.id = t.tailored_document_id
     where t.user_id = $1 order by t.created_at desc limit $2`,
    [userId, limit],
  );
  return rows.map((r) => ({
    id: r.id, jobKey: r.job_key, title: r.title ?? r.job_key, company: r.company ?? "", url: r.url ?? "",
    mode: r.mode, status: r.status, reason: r.reason, answers: r.answers ?? [], hasScreenshot: r.has_screenshot,
    hasFormScreenshot: r.has_form, hasResume: r.has_resume, hasCoverLetter: r.has_cover, tailoring: r.tailoring,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function attemptScreenshot(userId: string, id: string): Promise<Buffer | null> {
  const [row] = await sql<{ screenshot: Buffer | null }>(
    "select screenshot from apply_attempts where id = $1 and user_id = $2",
    [id, userId],
  );
  return row?.screenshot ? Buffer.from(row.screenshot) : null;
}
