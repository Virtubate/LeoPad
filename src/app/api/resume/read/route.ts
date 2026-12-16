import { currentUser } from "@/lib/core/auth";
import { error, guard } from "@/lib/core/http";
import { readResume, resumeReading } from "@/lib/profile/resume-reading";

export const maxDuration = 150;

/** What the AI's reading of the resume offers for the answers; `reading` is null until it has been read. */
export async function GET() {
  const user = await currentUser();
  if (!user) return error(401, "Sign in first.");
  return Response.json({ reading: await resumeReading(user.id) });
}

/** Reads the uploaded resume again into the structured profile. */
export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const result = await readResume(auth.user.id);
  return "error" in result ? error(result.status, result.error) : Response.json(result);
}
