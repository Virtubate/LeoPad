import { error, guard, readJson } from "@/lib/core/http";
import { isProfileReady, sanitizeProfile } from "@/lib/profile/profile";
import { saveProfile } from "@/lib/profile/store";

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  if (!body) return error(400, "Invalid request.");
  const profile = sanitizeProfile(body);
  if (!isProfileReady(profile)) return error(400, "Add at least one target title and one core skill.");
  await saveProfile(auth.user.id, profile);
  return Response.json({ ok: true });
}
