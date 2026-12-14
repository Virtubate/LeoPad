import { extractJsonObject, type ChatMessage } from "@/lib/ai/openrouter";

/** Everything "Ask LeoPad" may do. The model only picks from these; the server checks each one again. */
export type AgentAction =
  | { type: "set_auto_apply"; enabled: boolean }
  | { type: "set_daily_limit"; limit: number }
  | { type: "set_min_fit"; minFit: "good" | "strong" }
  | { type: "pause"; until: string }
  | { type: "resume" }
  | { type: "send_now"; count: number }
  | { type: "skip_company"; company: string }
  | { type: "add_titles"; titles: string[] }
  | { type: "remove_titles"; titles: string[] }
  | { type: "add_skip_terms"; terms: string[] }
  | { type: "add_locations"; locations: string[] }
  | { type: "set_salary_min"; amount: number };

export interface AgentPlan {
  reply: string;
  actions: AgentAction[];
}

export interface AskContext {
  localTime: string;
  enabled: boolean;
  pausedUntil: string | null;
  dailyLimit: number;
  minFit: string;
  sentToday: number;
  questionsWaiting: number;
  upNext: string[];
  recent: string[];
  targetTitles: string[];
  skipTerms: string[];
  locations: string[];
  salaryMin: number;
}

export function buildAskMessages(message: string, ctx: AskContext): ChatMessage[] {
  const system = `You are LeoPad, an agent that finds jobs and applies to them for one user. Turn the user's message into actions from this list, and write a short reply.

Actions (JSON objects):
- {"type":"set_auto_apply","enabled":true|false}  turn applying on its own on or off
- {"type":"set_daily_limit","limit":1-25}
- {"type":"set_min_fit","minFit":"good"|"strong"}  "good" means good and strong fits
- {"type":"pause","until":"<ISO 8601 time with offset>"}  at most 14 days ahead; "today" or "for the day" means until 8:00 tomorrow in the user's time zone
- {"type":"resume"}
- {"type":"send_now","count":1-3}  apply to the best queued jobs right away
- {"type":"skip_company","company":"<name>"}  never auto-apply to jobs at this company again
- {"type":"add_titles","titles":["..."]} / {"type":"remove_titles","titles":["..."]}  job titles to search for
- {"type":"add_skip_terms","terms":["..."]}  hide titles containing these words
- {"type":"add_locations","locations":["..."]}  preferred locations
- {"type":"set_salary_min","amount":<yearly USD>}

Rules:
- Only use actions the user clearly asked for. If they only ask a question, answer it from the status below with no actions.
- If the request needs something not in the list (writing emails, changing answers, applying on sites other than Greenhouse, Ashby and Lever), say so plainly and suggest the closest thing you can do.
- Reply in one or two short, plain sentences, first person, no dashes, no exclamation marks. Say what you did or will do.

Return only JSON: {"reply":"...","actions":[...]}`;
  const status = [
    `User's local time: ${ctx.localTime}`,
    `Auto-apply: ${ctx.enabled ? "on" : "off"}${ctx.pausedUntil ? `, paused until ${ctx.pausedUntil}` : ""}`,
    `Daily limit: ${ctx.dailyLimit}; sent in the last 24 hours: ${ctx.sentToday}; applying to: ${ctx.minFit === "strong" ? "strong fits only" : "good and strong fits"}`,
    `Questions waiting for the user: ${ctx.questionsWaiting}`,
    `Up next: ${ctx.upNext.join("; ") || "none"}`,
    `Recently applied: ${ctx.recent.join("; ") || "none"}`,
    `Target titles: ${ctx.targetTitles.join(", ") || "none"}`,
    `Hidden title words: ${ctx.skipTerms.join(", ") || "none"}`,
    `Preferred locations: ${ctx.locations.join(", ") || "none"}`,
    `Minimum salary: ${ctx.salaryMin ? `$${ctx.salaryMin.toLocaleString("en-US")}` : "none"}`,
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: `Status:\n${status}\n\nMessage:\n${message}` },
  ];
}

const words = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [])
    .map((s) => String(s).trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 10);

function parseAction(raw: unknown): AgentAction | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  switch (a.type) {
    case "set_auto_apply":
      return typeof a.enabled === "boolean" ? { type: a.type, enabled: a.enabled } : null;
    case "set_daily_limit": {
      const n = Math.round(Number(a.limit));
      return n >= 1 && n <= 25 ? { type: a.type, limit: n } : null;
    }
    case "set_min_fit":
      return a.minFit === "good" || a.minFit === "strong" ? { type: a.type, minFit: a.minFit } : null;
    case "pause": {
      const t = new Date(String(a.until)).getTime();
      return Number.isFinite(t) && t > Date.now() && t - Date.now() <= 14 * 86_400_000 ? { type: a.type, until: new Date(t).toISOString() } : null;
    }
    case "resume":
      return { type: a.type };
    case "send_now": {
      const n = Math.round(Number(a.count));
      return n >= 1 ? { type: a.type, count: Math.min(n, 3) } : null;
    }
    case "skip_company": {
      const company = String(a.company ?? "").trim().slice(0, 100);
      return company ? { type: a.type, company } : null;
    }
    case "add_titles":
    case "remove_titles": {
      const titles = words(a.titles);
      return titles.length ? { type: a.type, titles } : null;
    }
    case "add_skip_terms": {
      const terms = words(a.terms);
      return terms.length ? { type: a.type, terms } : null;
    }
    case "add_locations": {
      const locations = words(a.locations);
      return locations.length ? { type: a.type, locations } : null;
    }
    case "set_salary_min": {
      const n = Math.round(Number(a.amount));
      return n >= 0 && n <= 2_000_000 ? { type: a.type, amount: n } : null;
    }
    default:
      return null;
  }
}

/** The model's plan with anything unknown or out of range dropped. */
export function parseAgentPlan(reply: string): AgentPlan | null {
  const raw = extractJsonObject(reply);
  if (!raw) return null;
  const actions = (Array.isArray(raw.actions) ? raw.actions : []).slice(0, 8).map(parseAction).filter((a): a is AgentAction => a !== null);
  const text = typeof raw.reply === "string" ? raw.reply.trim().slice(0, 600) : "";
  return text || actions.length ? { reply: text, actions } : null;
}
