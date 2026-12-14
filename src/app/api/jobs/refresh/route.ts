import { guard } from "@/lib/core/http";
import { refreshBatch } from "@/lib/jobs/refresh";

export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  return Response.json(await refreshBatch());
}
