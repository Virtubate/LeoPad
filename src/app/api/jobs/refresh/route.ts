import { guard } from "@/lib/core/http";
import { refreshBatch } from "@/lib/jobs/refresh";

// A batch writes for up to 40 seconds after reading its boards' feeds.
export const maxDuration = 120;

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  return Response.json(await refreshBatch());
}
