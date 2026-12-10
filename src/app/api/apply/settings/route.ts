import { MAX_DAILY, saveApplySettings, VERDICTS } from "@/lib/autoapply/store";
import { error, guard, readJson } from "@/lib/http";

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  const dailyLimit = Number(body?.dailyLimit);
  const minVerdict = VERDICTS.find((v) => v === body?.minVerdict);
  if (typeof body?.enabled !== "boolean" || !Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > MAX_DAILY || !minVerdict) {
    return error(400, "Invalid request.");
  }
  await saveApplySettings(auth.user.id, { enabled: body.enabled, dailyLimit, minVerdict });
  return Response.json({ ok: true });
}
