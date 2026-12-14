import { error, guard, readJson } from "@/lib/core/http";
import { setAiConsent } from "@/lib/profile/store";

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  if (typeof body?.enabled !== "boolean") return error(400, "Invalid request.");
  await setAiConsent(auth.user.id, body.enabled);
  return Response.json({ ok: true });
}
