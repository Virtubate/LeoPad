import { randomUUID } from "node:crypto";
import { sql } from "@/lib/db";
import { error, guard, readJson } from "@/lib/http";
import { contactLine, redactContact } from "@/lib/privacy";
import { getProfile, hasAiConsent } from "@/lib/profiles-store";
import { LIMITS, release, reserve } from "@/lib/quota";
import { callOpenRouter, openRouterConfig } from "@/lib/openrouter";
import {
  buildMessages,
  parseTailoredDocument,
  sampleTailoring,
  type TailoredDocument,
} from "@/lib/tailor";

export const maxDuration = 120;

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const userId = auth.user.id;
  const body = await readJson(request);
  if (!body || typeof body.jobKey !== "string" || body.jobKey.length > 300) return error(400, "Invalid request.");
  const focusRole = typeof body.focusRole === "string" ? body.focusRole.trim().slice(0, 120) : "";
  if (!focusRole) return error(400, "Pick the role to focus on.");

  const [{ resume_text: resumeText } = { resume_text: null }] = await sql<{ resume_text: string | null }>(
    "select resume_text from profiles where user_id = $1",
    [userId],
  );
  if (!resumeText) return error(400, "Upload your resume on the Profile page first.");
  const [job] = await sql<{ title: string; company: string; description: string }>(
    "select title, company, description from jobs where key = $1",
    [body.jobKey],
  );
  if (!job) return error(404, "That job is no longer listed.");

  const profile = (await getProfile(userId))?.profile;
  const input = { resumeText, fullName: profile?.fullName ?? "", focusRole, job };
  const ai = openRouterConfig();
  let doc: TailoredDocument | null;
  let model: string;
  if (ai) {
    if (!(await hasAiConsent(userId))) return error(403, "Turn on AI reviews first.");
    if (!(await reserve(userId, "tailor"))) {
      return error(429, `You've tailored ${LIMITS.tailor} resumes today. Try again tomorrow.`);
    }
    model = ai.model;
    try {
      doc = parseTailoredDocument(
        await callOpenRouter(ai.apiKey, model, buildMessages({ ...input, resumeText: redactContact(resumeText) }), {
          timeoutMs: 100_000,
        }),
      );
    } catch {
      doc = null;
    }
    if (!doc) {
      await release(userId, "tailor", 1);
      return error(502, "The AI service didn't give a usable reply. Try again in a minute.");
    }
    doc.contact = contactLine(resumeText);
  } else if (process.env.NODE_ENV !== "production") {
    model = "sample";
    doc = sampleTailoring(input, [...(profile?.coreSkills ?? []), ...(profile?.secondarySkills ?? [])]);
  } else {
    return error(503, "Resume tailoring isn't set up yet.");
  }

  const id = randomUUID();
  await sql(
    "insert into tailored_documents (id, user_id, job_key, focus_role, content, model) values ($1, $2, $3, $4, $5, $6)",
    [id, userId, body.jobKey, focusRole, JSON.stringify(doc), model],
  );
  return Response.json({ id });
}
