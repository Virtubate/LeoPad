import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "@/lib/core/db";
import { callOpenRouter, openRouterConfig, OutOfCreditsError } from "@/lib/ai/openrouter";
import { recordUsage } from "@/lib/core/usage";
import { contactLine, redactContact } from "@/lib/core/privacy";
import { getProfile, hasAiConsent } from "@/lib/profile/store";
import { LIMITS, release, reserve } from "@/lib/core/quota";
import {
  buildLetterFixMessages, buildMessages, checkWording, keywordCoverage, letterProblems, parseLetterFix, parseTailoredDocument,
  resumeHeader, sampleTailoring, tailoredHeader, type TailoredDocument,
} from "./tailor";

export type TailorResult =
  | { ok: true; id: string; doc: TailoredDocument; model: string }
  | { ok: false; status: number; error: string };

/**
 * Tailors the user's resume for one job and stores the result as a new version. `limit` is how
 * many tailorings the day allows. Status 502 means this try failed and another may work; any
 * other failure will repeat until the user or the day changes something.
 */
export async function tailorForJob(userId: string, jobKey: string, focusRole: string, limit: number = LIMITS.tailor): Promise<TailorResult> {
  const fail = (status: number, error: string): TailorResult => ({ ok: false, status, error });
  const [{ resume_text: resumeText } = { resume_text: null }] = await sql<{ resume_text: string | null }>(
    "select resume_text from profiles where user_id = $1",
    [userId],
  );
  if (!resumeText) return fail(400, "Upload your resume in Settings first.");
  const [job] = await sql<{ title: string; company: string; description: string }>(
    "select title, company, description from jobs where key = $1",
    [jobKey],
  );
  if (!job) return fail(404, "That job is no longer listed.");

  const profile = (await getProfile(userId))?.profile;
  const input = { resumeText, fullName: profile?.fullName ?? "", focusRole, job };
  const ai = openRouterConfig();
  let doc: TailoredDocument | null;
  let model: string;
  if (ai) {
    if (!(await hasAiConsent(userId))) return fail(403, "Turn on AI reviews first.");
    if (!(await reserve(userId, "tailor", 1, limit))) return fail(429, `You've tailored ${limit} resumes today. Try again tomorrow.`);
    model = ai.model;
    let failure = "The AI service didn't give a usable reply. Try again in a minute.";
    let outOfCredits = false;
    try {
      doc = parseTailoredDocument(
        await callOpenRouter(ai.apiKey, model, buildMessages({ ...input, resumeText: redactContact(resumeText) }), {
          timeoutMs: 115_000,
          maxTokens: 32_000,
          onUsage: recordUsage(userId, "tailor"),
        }),
      );
    } catch (e) {
      if (e instanceof OutOfCreditsError) {
        failure = e.message;
        outOfCredits = true;
      }
      console.error("tailoring failed:", e instanceof Error ? e.message : e);
      doc = null;
    }
    const tally = { kept: 0, removed: 0 };
    const checked = doc && checkWording(doc, resumeText, tally);
    if (!checked) {
      // Counts only, so the next one thrown away can be told from a job that always fails.
      if (doc) console.error(`tailoring thrown away for ${jobKey}: ${tally.removed} lines weren't the resume's words, ${tally.kept} were`);
      await release(userId, "tailor", 1);
      return fail(outOfCredits ? 402 : 502, doc ? "The AI changed too much of your resume, so LeoPad didn't use it. Try again." : failure);
    }
    doc = checked.doc;
    doc.keywords = keywordCoverage(doc);
    const problems = doc.coverLetter ? letterProblems(doc.coverLetter, job.company) : [];
    if (problems.length) {
      try {
        const fixed = parseLetterFix(
          await callOpenRouter(ai.apiKey, model, buildLetterFixMessages(doc.coverLetter, problems, job.company), { timeoutMs: 60_000, maxTokens: 3000, onUsage: recordUsage(userId, "letter_fix") }),
        );
        if (fixed && letterProblems(fixed, job.company).length < problems.length) doc.coverLetter = fixed;
      } catch (e) {
        console.error("cover letter fix failed:", e instanceof Error ? e.message : e);
      }
    }
  } else if (process.env.NODE_ENV !== "production") {
    model = "sample";
    doc = sampleTailoring(input, [...(profile?.coreSkills ?? []), ...(profile?.secondarySkills ?? [])]);
  } else {
    return fail(503, "Resume tailoring isn't set up yet.");
  }
  const original = resumeHeader(resumeText, input.fullName);
  if (!original.contact) original.contact = contactLine(resumeText);
  const { header, edit } = tailoredHeader(original, doc.header.tagline, resumeText);
  doc.header = header;
  if (edit) doc.edits = [edit, ...(doc.edits ?? [])];

  const id = randomUUID();
  await sql(
    "insert into tailored_documents (id, user_id, job_key, focus_role, content, model) values ($1, $2, $3, $4, $5, $6)",
    [id, userId, jobKey, focusRole, JSON.stringify(doc), model],
  );
  return { ok: true, id, doc, model };
}
