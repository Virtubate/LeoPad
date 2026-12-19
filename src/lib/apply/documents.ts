import "server-only";
import { sql } from "@/lib/core/db";
import { renderCoverLetterPdf, renderResumePdf } from "@/lib/documents/resume-pdf";
import { isCurrentDocument, type TailoredDocument } from "@/lib/documents/tailor";
import { tailorForJob } from "@/lib/documents/tailoring";
import type { JobRow } from "./attempts";

export interface Documents {
  resume: { name: string; buffer: Buffer };
  /** The letter as a PDF, and as text for a form that takes it in a text box. */
  coverLetter: { name: string; buffer: Buffer; text: string } | null;
  tailoredId: string | null;
  /** The job the resume was tailored for, read from the stored document; null for the uploaded resume. */
  tailoredFor: string | null;
}

/** Tailoring is on and produced nothing. `forUser`: it will fail for every job until the user or the day changes something. */
export interface NoDocuments {
  error: string;
  forUser: boolean;
}

/**
 * Auto-apply tailors each job once and the daily application limit already caps the jobs, so its
 * own allowance only guards against a runaway loop. The smaller one in LIMITS is for the Tailor page.
 */
const AUTO_TAILOR_CEILING = 80;
/** Time a second tailoring and the form after it need: the AI call may take 115 seconds, the browser about 70. */
const SECOND_TRY_MS = 185_000;
/** How long a tailored version is used again for the same job, as long as the profile hasn't changed since. */
const REUSE_DAYS = 14;

/** The newest tailored version for this job that is still current: made after the profile last changed, and recent. */
async function savedTailoring(userId: string, jobKey: string): Promise<{ id: string; doc: TailoredDocument; jobKey: string } | null> {
  const [row] = await sql<{ id: string; content: unknown; job_key: string }>(
    `select d.id, d.content, d.job_key from tailored_documents d
     join profiles p on p.user_id = d.user_id
     where d.user_id = $1 and d.job_key = $2 and d.created_at >= p.updated_at
       and d.created_at > now() - make_interval(days => $3)
     order by d.created_at desc limit 1`,
    [userId, jobKey, REUSE_DAYS],
  );
  return row && isCurrentDocument(row.content) ? { id: row.id, doc: row.content, jobKey: row.job_key } : null;
}

/**
 * What to upload for a job. With tailoring on: the tailored resume and cover letter, made once per
 * job and used again by later tries, or the reason there isn't one. LeoPad never falls back to the
 * plain resume then, since that sends a weaker application than the user asked for. With tailoring
 * off: the uploaded resume. Null when the uploaded PDF is missing. `deadline` is when the caller's
 * time runs out (epoch ms): a tailoring the checks threw away is asked for once more when it leaves room.
 */
export async function documentsFor(userId: string, job: JobRow, tailor: boolean, focusRole: string, deadline?: number): Promise<Documents | NoDocuments | null> {
  const [row] = await sql<{ resume_pdf: Buffer | null; data: { fullName?: string } }>(
    "select resume_pdf, data from profiles where user_id = $1",
    [userId],
  );
  const fullName = row?.data?.fullName ?? "";
  const name = (fullName || "Resume").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (!tailor) {
    return row?.resume_pdf ? { resume: { name: `${name}_Resume.pdf`, buffer: Buffer.from(row.resume_pdf) }, coverLetter: null, tailoredId: null, tailoredFor: null } : null;
  }
  let tailored = await savedTailoring(userId, job.key);
  if (!tailored) {
    let result = await tailorForJob(userId, job.key, focusRole, AUTO_TAILOR_CEILING);
    // Status 502 is a reply that couldn't be used (about one in seven stray too far from the resume).
    // That is chance, not the job, so it is asked for again rather than costing the job its turn.
    if (!result.ok && result.status === 502 && deadline !== undefined && Date.now() + SECOND_TRY_MS < deadline) {
      result = await tailorForJob(userId, job.key, focusRole, AUTO_TAILOR_CEILING);
    }
    if (!result.ok) return { error: result.error, forUser: result.status !== 502 && result.status !== 404 };
    // Read back, not assumed: the checklist compares this with the job being applied to.
    const [made] = await sql<{ job_key: string }>("select job_key from tailored_documents where id = $1 and user_id = $2", [result.id, userId]);
    if (!made) return { error: "The tailored resume wasn't saved.", forUser: false };
    tailored = { id: result.id, doc: result.doc, jobKey: made.job_key };
  }
  return {
    resume: { name: `${name}_Resume.pdf`, buffer: Buffer.from(await renderResumePdf(fullName, tailored.doc)) },
    coverLetter: tailored.doc.coverLetter.trim()
      ? { name: `${name}_Cover_Letter.pdf`, buffer: Buffer.from(await renderCoverLetterPdf(fullName, tailored.doc)), text: tailored.doc.coverLetter.trim() }
      : null,
    tailoredId: tailored.id,
    tailoredFor: tailored.jobKey,
  };
}
