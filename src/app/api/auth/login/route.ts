import { signIn } from "@/lib/core/auth";
import { crossSiteRejection, error, readJson } from "@/lib/core/http";

export async function POST(request: Request) {
  const rejected = crossSiteRejection(request);
  if (rejected) return rejected;
  const body = await readJson(request);
  if (!body || typeof body.email !== "string" || typeof body.password !== "string" || body.password.length > 200) {
    return error(400, "Enter your email and password.");
  }
  const result = await signIn(body.email, body.password);
  return result.error ? error(401, result.error) : Response.json({ ok: true });
}
