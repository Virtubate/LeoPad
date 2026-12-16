import { pinFit } from "@/lib/apply/backlog";
import { error, guard, readJson } from "@/lib/core/http";

/** `{jobKey, pinned: true}` moves a job to the front of the queue, out of On hold if it was there; `pinned: false` puts it back in fit order. */
export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  const jobKey = typeof body?.jobKey === "string" ? body.jobKey : "";
  if (!jobKey || jobKey.length > 300 || typeof body?.pinned !== "boolean") return error(400, "Invalid request.");
  if (!(await pinFit(auth.user.id, jobKey, body.pinned))) return error(404, "That job isn't in your reviewed fits.");
  return Response.json({ ok: true });
}
