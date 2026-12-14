import { TOP_COUNT } from "@/lib/apply/top";
import { startApplying } from "@/lib/apply/now";
import { error, guard, readJson } from "@/lib/core/http";

export const maxDuration = 300;

/** Sends the best queued jobs now (`{count}`, default and at most TOP_COUNT); the work runs after the reply. */
export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  const count = Math.trunc(Number(body?.count)) || TOP_COUNT;
  const result = await startApplying(auth.user.id, count);
  if ("error" in result) return error(result.status, result.error);
  return Response.json(result, { status: 202 });
}
