import { reviewNextBatch } from "@/lib/matching/fits";
import { guard } from "@/lib/core/http";

export const maxDuration = 120;

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  return Response.json(await reviewNextBatch(auth.user.id));
}
