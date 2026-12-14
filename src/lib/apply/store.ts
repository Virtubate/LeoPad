import "server-only";
import { sql } from "@/lib/core/db";

export const VERDICTS = ["strong", "good"] as const;
export const MAX_DAILY = 25;

export interface ApplySettings {
  enabled: boolean;
  dailyLimit: number;
  minVerdict: (typeof VERDICTS)[number];
}

export interface ApplySettingsView extends ApplySettings {
  pausedUntil: string | null;
  skipCompanies: string[];
}

export async function getApplySettings(userId: string): Promise<ApplySettingsView> {
  const [row] = await sql<{ enabled: boolean; daily_limit: number; min_verdict: string; paused_until: Date | null; skip_companies: string[] }>(
    "select enabled, daily_limit, min_verdict, case when paused_until > now() then paused_until end as paused_until, skip_companies from apply_settings where user_id = $1",
    [userId],
  );
  return {
    enabled: row?.enabled ?? false,
    dailyLimit: row?.daily_limit ?? 10,
    minVerdict: row?.min_verdict === "strong" ? "strong" : "good",
    pausedUntil: row?.paused_until ? new Date(row.paused_until).toISOString() : null,
    skipCompanies: row?.skip_companies ?? [],
  };
}

/** Replaces the list of companies auto-apply never applies to. */
export async function saveSkipCompanies(userId: string, companies: string[]): Promise<void> {
  await sql(
    `insert into apply_settings (user_id, skip_companies, updated_at) values ($1, $2, now())
     on conflict (user_id) do update set skip_companies = excluded.skip_companies, updated_at = now()`,
    [userId, companies],
  );
}

/** Pauses scheduled applications until `until`, or resumes them when null. */
export async function setPause(userId: string, until: Date | null): Promise<void> {
  await sql(
    `insert into apply_settings (user_id, paused_until, updated_at) values ($1, $2, now())
     on conflict (user_id) do update set paused_until = excluded.paused_until, updated_at = now()`,
    [userId, until],
  );
}

export async function saveApplySettings(userId: string, s: ApplySettings): Promise<void> {
  await sql(
    `insert into apply_settings (user_id, enabled, daily_limit, min_verdict, updated_at) values ($1, $2, $3, $4, now())
     on conflict (user_id) do update set enabled = excluded.enabled, daily_limit = excluded.daily_limit,
       min_verdict = excluded.min_verdict, updated_at = now()`,
    [userId, s.enabled, s.dailyLimit, s.minVerdict],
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
