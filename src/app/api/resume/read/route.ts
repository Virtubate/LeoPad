import { error, guard } from "@/lib/core/http";
import { readResume } from "@/lib/profile/resume-reading";

export const maxDuration = 150;

/** Reads the uploaded resume again into the structured profile. */
export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const result = await readResume(auth.user.id);
  return "error" in result ? error(result.status, result.error) : Response.json(result);
}
