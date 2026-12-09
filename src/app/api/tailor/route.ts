import { randomUUID } from "node:crypto";
import { sql } from "@/lib/db";
import { error, guard, readJson } from "@/lib/http";
import { getProfile } from "@/lib/profiles-store";
import {
  buildMessages,
  callOpenRouter,
  DEFAULT_MODEL,
  parseTailoredDocument,
  sampleTailoring,
  type TailoredDocument,
} from "@/lib/tailor";

export const maxDuration = 120;

const DAILY_LIMIT = 25;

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

  const [{ count }] = await sql<{ count: number }>(
    "select count(*)::int as count from tailored_documents where user_id = $1 and created_at > now() - interval '1 day'",
    [userId],
  );
  if (count >= DAILY_LIMIT) return error(429, `You've tailored ${DAILY_LIMIT} resumes today. Try again tomorrow.`);

  const profile = (await getProfile(userId))?.profile;
  const input = { resumeText, fullName: profile?.fullName ?? "", focusRole, job };
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  let doc: TailoredDocument | null;
  let model: string;
  if (apiKey) {
    model = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_MODEL;
    try {
      doc = parseTailoredDocument(await callOpenRouter(apiKey, model, buildMessages(input)));
    } catch {
      return error(502, "The AI service didn't respond. Try again in a minute.");
    }
    if (!doc) return error(502, "The AI reply couldn't be used. Try again.");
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
