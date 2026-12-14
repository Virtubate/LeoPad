import { missingAnswers, sanitizeApplicationProfile } from "@/lib/profile/application-profile";
import { saveApplicationProfile } from "@/lib/profile/application-store";
import { encryptionProblem } from "@/lib/core/crypto";
import { error, guard, readJson } from "@/lib/core/http";

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const problem = encryptionProblem();
  if (problem) return error(503, `Saving application answers isn't set up yet. ${problem} Ask the LeoPad admin.`);
  const body = await readJson(request);
  if (!body) return error(400, "Invalid request.");
  const profile = sanitizeApplicationProfile(body);
  await saveApplicationProfile(auth.user.id, profile);
  return Response.json({ ok: true, missing: missingAnswers(profile) });
}
