import { resumeAfterAnswers } from "@/lib/apply/now";
import { answerBankQuestion, answerQuestion } from "@/lib/answers/store";
import { error, guard, readJson } from "@/lib/core/http";

export const maxDuration = 300;

type Item = { id: string; answer: string | null } | { key: string; answer: string };

function parseItem(raw: unknown): Item | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const answer = typeof r.answer === "string" && r.answer.trim() ? r.answer.trim().slice(0, 2000) : null;
  if (typeof r.key === "string" && r.key.length > 0 && r.key.length <= 300) return answer ? { key: r.key, answer } : null;
  if (typeof r.id === "string" && /^[0-9a-f-]{36}$/i.test(r.id)) return { id: r.id, answer };
  return null;
}

/**
 * Saves one answer (`{id|key, answer}`) or a card's worth (`{answers: [...]}`). With `resumeJobKey`, the
 * held application for that job continues once all its questions are answered.
 */
export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  const raw = Array.isArray(body?.answers) ? (body.answers as unknown[]).slice(0, 100) : [body];
  const items = raw.map(parseItem);
  if (!items.length || items.some((i) => i === null)) return error(400, "Invalid request.");
  for (const item of items as Item[]) {
    const ok = "key" in item
      ? await answerBankQuestion(auth.user.id, item.key, item.answer)
      : await answerQuestion(auth.user.id, item.id, item.answer);
    if (!ok) return error(404, "Question not found.");
  }
  const jobKey = typeof body?.resumeJobKey === "string" && body.resumeJobKey.length <= 300 ? body.resumeJobKey : null;
  return Response.json({ ok: true, note: jobKey ? await resumeAfterAnswers(auth.user.id, jobKey) : "Saved" });
}
