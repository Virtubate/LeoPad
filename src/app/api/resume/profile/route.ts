import { getApplicationProfile } from "@/lib/profile/application-store";
import { currentUser } from "@/lib/core/auth";
import { error, guard, readJson } from "@/lib/core/http";
import { sanitizeResumeProfile } from "@/lib/profile/resume-profile";
import { getResumeProfile, saveResumeProfile } from "@/lib/profile/resume-reading";

/** The structured resume and the profile facts it fills, for the signed-in user. */
export async function GET() {
  const user = await currentUser();
  if (!user) return error(401, "Sign in first.");
  const [resume, app] = await Promise.all([getResumeProfile(user.id), getApplicationProfile(user.id)]);
  return Response.json({ ...resume, background: app?.background ?? null });
}

/** Saves the user's edits to the structured resume (`{profile}`). */
export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  if (!body?.profile || typeof body.profile !== "object") return error(400, "Invalid request.");
  const profile = sanitizeResumeProfile(body.profile as Record<string, unknown>);
  return Response.json({ profile, background: await saveResumeProfile(auth.user.id, profile) });
}
