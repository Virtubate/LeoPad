import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "./db";
import { callOpenRouter, openRouterConfig, OutOfCreditsError } from "./openrouter";
import { contactLine, redactContact } from "./privacy";
import { getProfile, hasAiConsent } from "./profiles-store";
import { LIMITS, release, reserve } from "./quota";
import { buildMessages, keepVerbatim, parseTailoredDocument, resumeHeader, sampleTailoring, type TailoredDocument } from "./tailor";

export type TailorResult =
  | { ok: true; id: string; doc: TailoredDocument; model: string }
  | { ok: false; status: number; error: string };

/** Tailors the user's resume for one job and stores the result as a new version. */
export async function tailorForJob(userId: string, jobKey: string, focusRole: string): Promise<TailorResult> {
  const fail = (status: number, error: string): TailorResult => ({ ok: false, status, error });
  const [{ resume_text: resumeText } = { resume_text: null }] = await sql<{ resume_text: string | null }>(
    "select resume_text from profiles where user_id = $1",
    [userId],
  );
  if (!resumeText) return fail(400, "Upload your resume on the Profile page first.");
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
    if (!(await reserve(userId, "tailor"))) return fail(429, `You've tailored ${LIMITS.tailor} resumes today. Try again tomorrow.`);
    model = ai.model;
    let failure = "The AI service didn't give a usable reply. Try again in a minute.";
    try {
      doc = parseTailoredDocument(
        await callOpenRouter(ai.apiKey, model, buildMessages({ ...input, resumeText: redactContact(resumeText) }), {
          timeoutMs: 110_000,
          maxTokens: 12_000,
        }),
      );
    } catch (e) {
      if (e instanceof OutOfCreditsError) failure = e.message;
      console.error("tailoring failed:", e instanceof Error ? e.message : e);
      doc = null;
    }
    const checked = doc && keepVerbatim(doc, resumeText);
    if (!checked) {
      await release(userId, "tailor", 1);
      return fail(502, doc ? "The AI changed the wording of your resume, so LeoPad didn't use it. Try again." : failure);
    }
    doc = checked.doc;
    if (checked.removed > 0) doc.changes.push(`Left out ${checked.removed} line${checked.removed === 1 ? "" : "s"} the AI reworded instead of copying.`);
  } else if (process.env.NODE_ENV !== "production") {
    model = "sample";
    doc = sampleTailoring(input, [...(profile?.coreSkills ?? []), ...(profile?.secondarySkills ?? [])]);
  } else {
    return fail(503, "Resume tailoring isn't set up yet.");
  }
  doc.header = resumeHeader(resumeText, input.fullName);
  if (!doc.header.contact) doc.header.contact = contactLine(resumeText);

  const id = randomUUID();
  await sql(
    "insert into tailored_documents (id, user_id, job_key, focus_role, content, model) values ($1, $2, $3, $4, $5, $6)",
    [id, userId, jobKey, focusRole, JSON.stringify(doc), model],
  );
  return { ok: true, id, doc, model };
}
