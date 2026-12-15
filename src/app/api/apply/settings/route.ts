import { MAX_DAILY, saveApplySettings, saveOnlyCompanies, saveSkipCompanies, saveTimeZone, VERDICTS } from "@/lib/apply/settings";
import { validTimeZone } from "@/lib/apply/top";
import { error, guard, readJson } from "@/lib/core/http";

/**
 * Saves `{enabled, dailyLimit, minVerdict}`, or just `{skipCompanies}` (never auto-applied to), or just
 * `{onlyCompanies}` (the only ones auto-applied to), or just `{timeZone}` (from the browser).
 */
export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  const list = Array.isArray(body?.skipCompanies) ? body.skipCompanies : Array.isArray(body?.onlyCompanies) ? body.onlyCompanies : null;
  if (list) {
    const seen = new Set<string>();
    const companies = (list as unknown[])
      .map((c) => String(c).trim().slice(0, 100))
      .filter((c) => c && !seen.has(c.toLowerCase()) && seen.add(c.toLowerCase()))
      .slice(0, 200);
    await (Array.isArray(body?.skipCompanies) ? saveSkipCompanies : saveOnlyCompanies)(auth.user.id, companies);
    return Response.json({ ok: true });
  }
  if (body?.timeZone !== undefined) {
    if (!validTimeZone(body.timeZone)) return error(400, "Invalid request.");
    await saveTimeZone(auth.user.id, body.timeZone);
    return Response.json({ ok: true });
  }
  const dailyLimit = Number(body?.dailyLimit);
  const minVerdict = VERDICTS.find((v) => v === body?.minVerdict);
  if (typeof body?.enabled !== "boolean" || !Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > MAX_DAILY || !minVerdict) {
    return error(400, "Invalid request.");
  }
  await saveApplySettings(auth.user.id, { enabled: body.enabled, dailyLimit, minVerdict });
  return Response.json({ ok: true });
}
