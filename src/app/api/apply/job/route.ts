import { applyToJob } from "@/lib/apply/run";
import { error, guard, readJson } from "@/lib/core/http";

export const maxDuration = 300;

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  const jobKey = typeof body?.jobKey === "string" ? body.jobKey : "";
  const mode = body?.mode === "submit" ? "submit" : body?.mode === "dry_run" ? "dry_run" : null;
  if (!jobKey || jobKey.length > 200 || !mode) return error(400, "Invalid request.");
  return Response.json(await applyToJob(auth.user.id, jobKey, mode));
}
