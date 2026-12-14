import { error, guard, readJson } from "@/lib/core/http";
import { tailorForJob } from "@/lib/documents/tailoring";

export const maxDuration = 240;

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  if (!body || typeof body.jobKey !== "string" || body.jobKey.length > 300) return error(400, "Invalid request.");
  const focusRole = typeof body.focusRole === "string" ? body.focusRole.trim().slice(0, 120) : "";
  if (!focusRole) return error(400, "Pick the role to focus on.");
  const result = await tailorForJob(auth.user.id, body.jobKey, focusRole);
  return result.ok ? Response.json({ id: result.id }) : error(result.status, result.error);
}
