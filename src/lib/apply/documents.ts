import "server-only";
import { sql } from "@/lib/core/db";
import { renderCoverLetterPdf, renderResumePdf } from "@/lib/documents/resume-pdf";
import { tailorForJob } from "@/lib/documents/tailoring";
import type { JobRow } from "./attempts";

export interface Documents {
  resume: { name: string; buffer: Buffer };
  coverLetter: { name: string; buffer: Buffer } | null;
  tailoredId: string | null;
}

/** A freshly tailored resume and cover letter when tailoring is on and works, otherwise the uploaded resume. */
export async function documentsFor(userId: string, job: JobRow, tailor: boolean, focusRole: string): Promise<Documents | null> {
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
