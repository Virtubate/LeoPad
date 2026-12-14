import { digestForToken, saveDigestAnswers } from "@/lib/answers/links";
import { crossSiteRejection, error, readJson } from "@/lib/core/http";

/** Answers from the page a questions email links to; the signed link stands in for a sign-in. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const rejected = crossSiteRejection(request);
  if (rejected) return rejected;
  const form = await digestForToken((await params).token);
  if (!form) return error(404, "This link has expired. Answer on the Answers page instead.");
  const body = await readJson(request);
  const raw = Array.isArray(body?.answers) ? (body.answers as unknown[]).slice(0, 100) : null;
  if (!raw) return error(400, "Invalid request.");
  const answers = raw.flatMap((a) => {
    const r = a as Record<string, unknown> | null;
    return r && typeof r.id === "string" && typeof r.answer === "string" ? [{ id: r.id, answer: r.answer }] : [];
  });
  return Response.json({ saved: await saveDigestAnswers(form, answers) });
}
