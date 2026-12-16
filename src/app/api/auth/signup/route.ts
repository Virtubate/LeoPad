import { inviteCodeAccepted, signUp } from "@/lib/core/auth";
import { crossSiteRejection, error, readJson } from "@/lib/core/http";
import { validateCredentials } from "@/lib/core/password";

export async function POST(request: Request) {
  const rejected = crossSiteRejection(request);
  if (rejected) return rejected;
  const body = await readJson(request);
  if (!body) return error(400, "Invalid request.");
  if (!inviteCodeAccepted(body.inviteCode)) return error(403, "That invite code isn't valid.");
  const invalid = validateCredentials(body.email, body.password);
  if (invalid) return error(400, invalid);
  const result = await signUp(body.email as string, body.password as string);
  return result.error ? error(result.status ?? 409, result.error) : Response.json({ ok: true });
}
