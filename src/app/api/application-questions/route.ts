import { answerQuestion } from "@/lib/application-store";
import { error, guard, readJson } from "@/lib/http";

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return error(400, "Invalid request.");
  const answer = typeof body?.answer === "string" && body.answer.trim() ? body.answer.trim().slice(0, 2000) : null;
  if (!(await answerQuestion(auth.user.id, id, answer))) return error(404, "Question not found.");
  return Response.json({ ok: true });
}
