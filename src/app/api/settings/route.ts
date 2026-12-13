import { missingAnswers, sanitizeApplicationProfile } from "@/lib/application-profile";
import { saveApplicationProfile } from "@/lib/application-store";
import { encryptionProblem } from "@/lib/crypto";
import { error, guard, readJson } from "@/lib/http";
import { isProfileReady, sanitizeProfile } from "@/lib/profile";
import { saveProfile } from "@/lib/profiles-store";
import { syncSearchProfile } from "@/lib/settings";

/**
 * Saves the whole settings page (autosaved as the user types). The search profile is only
 * stored once it has a target title and a core skill, because matching needs both.
 */
export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const problem = encryptionProblem();
  if (problem) return error(503, `Saving settings isn't set up yet. ${problem}`);
  const body = await readJson(request);
  if (!body || typeof body.search !== "object" || typeof body.application !== "object" || !body.search || !body.application) {
    return error(400, "Invalid request.");
  }
  const application = sanitizeApplicationProfile(body.application as Record<string, unknown>);
  const search = syncSearchProfile(sanitizeProfile(body.search as Record<string, unknown>), application);
  await saveApplicationProfile(auth.user.id, application);
  const searchReady = isProfileReady(search);
  if (searchReady) await saveProfile(auth.user.id, search);
  return Response.json({ ok: true, missing: missingAnswers(application), searchReady });
}
