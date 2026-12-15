import "server-only";
import { sql } from "@/lib/core/db";
import { submissionProblems } from "./checklist";
import { haltSending } from "./settings";

/**
 * The watchdog: after an application is submitted, reads back what was stored about it and checks
 * it against the checklist, independently of the code that sent it. If it went out incomplete,
 * all sending stops until the user resumes, and the app says why. Returns the problems found.
 */
export async function auditSubmission(
  userId: string,
  attemptId: string,
  expected: { wantsTailoring: boolean; wantsCoverLetter: boolean; coverLetterSlot: boolean },
): Promise<string[]> {
  let problems: string[];
  let job = "a job";
  try {
    const [row] = await sql<{
      job_key: string; company: string | null; title: string | null; resume_pdf: Uint8Array | null; uploaded: Uint8Array | null;
      tailored_for: string | null; cover_letter_attached: boolean; answers: { label?: string; value?: string }[] | null;
    }>(
      `select a.job_key, j.company, j.title, a.resume_pdf, p.resume_pdf as uploaded, d.job_key as tailored_for,
              a.cover_letter_attached, a.answers
       from apply_attempts a
       left join jobs j on j.key = a.job_key
       left join profiles p on p.user_id = a.user_id
       left join tailored_documents d on d.id = a.tailored_document_id and d.user_id = a.user_id
       where a.id = $1 and a.user_id = $2 and a.status = 'submitted'`,
      [attemptId, userId],
    );
    if (!row) {
      problems = ["its record couldn't be found"];
    } else {
      if (row.company) job = row.title ? `${row.company} (${row.title})` : row.company;
      const sent = row.resume_pdf ? Buffer.from(row.resume_pdf) : null;
      problems = submissionProblems({
        jobKey: row.job_key,
        ...expected,
        resumeKept: Boolean(sent?.length),
        sentUploadedResume: Boolean(sent && row.uploaded && Buffer.compare(sent, Buffer.from(row.uploaded)) === 0),
        tailoredFor: row.tailored_for,
        coverLetterAttached: row.cover_letter_attached,
        blankAnswers: (row.answers ?? []).filter((a) => !String(a.value ?? "").trim()).map((a) => String(a.label ?? "a field").slice(0, 60)),
      });
    }
  } catch (e) {
    // An application nobody could check is treated like one that failed the check.
    console.error("watchdog failed:", e instanceof Error ? e.message : e);
    problems = ["its record couldn't be checked"];
  }
  if (problems.length) {
    const reason = `LeoPad stopped sending. The application to ${job} went out, but ${problems.join("; ")}.`;
    console.error("watchdog:", attemptId, reason);
    await haltSending(userId, reason);
  }
  return problems;
}
