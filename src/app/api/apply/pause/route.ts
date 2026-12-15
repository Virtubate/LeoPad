import { clearHalt, setPause } from "@/lib/apply/settings";
import { error, guard, readJson } from "@/lib/core/http";

const MAX_PAUSE_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * `{until: ISO time}` pauses auto-apply until then (at most two weeks); `{until: null}` resumes it.
 * `{clearHalt: true}` lets sending continue after the watchdog stopped it.
 */
export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  if (body?.clearHalt === true) {
    await clearHalt(auth.user.id);
    return Response.json({ ok: true });
  }
  if (!body || !("until" in body)) return error(400, "Invalid request.");
  if (body.until === null) {
    await setPause(auth.user.id, null);
    return Response.json({ ok: true, pausedUntil: null });
  }
  const until = new Date(String(body.until));
  const ms = until.getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0 || ms > MAX_PAUSE_MS) return error(400, "Pick a time within the next two weeks.");
  await setPause(auth.user.id, until);
  return Response.json({ ok: true, pausedUntil: until.toISOString() });
}
