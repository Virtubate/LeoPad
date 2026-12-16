import { runActions } from "@/lib/agent/ask";
import { buildAskMessages, parseAgentPlan } from "@/lib/agent/commands";
import { agentStatus } from "@/lib/agent/status";
import { error, guard, readJson } from "@/lib/core/http";
import { callOpenRouter, openRouterConfig, OutOfCreditsError } from "@/lib/ai/openrouter";
import { recordUsage } from "@/lib/core/usage";
import { getProfile } from "@/lib/profile/store";
import { release, reserve } from "@/lib/core/quota";

export const maxDuration = 300;

/** "Ask LeoPad": a typed instruction becomes checked actions on settings and the queue, plus a short reply. */
export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  const message = typeof body?.message === "string" ? body.message.trim().slice(0, 500) : "";
  if (!message) return error(400, "Type what you'd like me to do.");
  const localTime = typeof body?.localTime === "string" ? body.localTime.slice(0, 60) : new Date().toISOString();
  const ai = openRouterConfig();
  if (!ai) return error(503, "Ask LeoPad needs an AI key on the server.");
  if (!(await reserve(auth.user.id, "ask"))) return error(429, "That's enough instructions for today. Try again tomorrow.");

  const [status, saved] = await Promise.all([agentStatus(auth.user.id), getProfile(auth.user.id)]);
  const p = saved?.profile;
  let plan;
  try {
    const reply = await callOpenRouter(
      ai.apiKey,
      ai.model,
      buildAskMessages(message, {
        localTime,
        enabled: status.enabled,
        pausedUntil: status.pausedUntil,
        dailyLimit: status.dailyLimit,
        minFit: status.minVerdict,
        sentToday: status.sentToday,
        questionsWaiting: status.questionsWaiting,
        upNext: status.upNext.map((j) => `${j.title} at ${j.company}`),
        recent: status.recent.map((r) => `${r.title} at ${r.company}`),
        targetTitles: p?.targetTitles ?? [],
        skipTerms: p?.excludeTitleTerms ?? [],
        locations: p?.preferredLocations ?? [],
        salaryMin: p?.salaryMin ?? 0,
      }),
      { maxTokens: 800, timeoutMs: 40_000, onUsage: recordUsage(auth.user.id, "ask") },
    );
    plan = parseAgentPlan(reply);
  } catch (e) {
    await release(auth.user.id, "ask", 1);
    return error(502, e instanceof OutOfCreditsError ? e.message : "I couldn't reach the AI just now. Try again in a minute.");
  }
  if (!plan) return error(502, "I didn't understand that. Try saying it another way.");
  const done = await runActions(auth.user.id, plan.actions);
  return Response.json({ reply: plan.reply, done });
}
