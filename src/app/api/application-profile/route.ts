import { missingAnswers, sanitizeApplicationProfile } from "@/lib/application-profile";
import { saveApplicationProfile } from "@/lib/application-store";
import { encryptionReady } from "@/lib/crypto";
import { error, guard, readJson } from "@/lib/http";

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  if (!encryptionReady()) return error(503, "Saving application answers isn't set up yet. Ask the LeoPad admin.");
  const body = await readJson(request);
  if (!body) return error(400, "Invalid request.");
  const profile = sanitizeApplicationProfile(body);
  await saveApplicationProfile(auth.user.id, profile);
  return Response.json({ ok: true, missing: missingAnswers(profile) });
}
