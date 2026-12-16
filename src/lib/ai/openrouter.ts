export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

export const DEFAULT_MODEL = "x-ai/grok-4.7";
/** Screening and fit reviews run often, so they use a fast, inexpensive model. */
export const DEFAULT_REVIEW_MODEL = "anthropic/claude-haiku-5.5";

/**
 * The key and model to use, or null when no key is configured. "review" is for the high-volume
 * screening and fit reviews; everything the user reads as their own writing uses the main model.
 */
export function openRouterConfig(task: "main" | "review" = "main"): { apiKey: string; model: string } | null {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return null;
  const main = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_MODEL;
  return { apiKey, model: task === "review" ? process.env.OPENROUTER_REVIEW_MODEL?.trim() || DEFAULT_REVIEW_MODEL : main };
}

export class OutOfCreditsError extends Error {
  constructor() {
    super("The OpenRouter account is out of credits. Add credits at openrouter.ai/settings/credits.");
  }
}

/** What one call used, as OpenRouter reports it. `costUsd` is what it charged, or null when it didn't say. */
export interface AiUsage {
  model: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number | null;
}

const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0);

/** `onUsage` is told what the call used once OpenRouter answers, whether or not the reply turns out usable. */
export async function callOpenRouter(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  options: { maxTokens?: number; timeoutMs?: number; onUsage?: (usage: AiUsage) => unknown } = {},
): Promise<string> {
  const resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "X-Title": "LeoPad" },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.2,
      max_tokens: options.maxTokens ?? 4000,
      response_format: { type: "json_object" },
      usage: { include: true },
    }),
    signal: AbortSignal.timeout(options.timeoutMs ?? 90_000),
  });
  if (resp.status === 402) throw new OutOfCreditsError();
  if (!resp.ok) throw new Error(`OpenRouter returned HTTP ${resp.status}`);
  const data = await resp.json();
  if (options.onUsage && data?.usage) {
    const cost = data.usage.cost;
    const usage = {
      model,
      promptTokens: count(data.usage.prompt_tokens),
      completionTokens: count(data.usage.completion_tokens),
      costUsd: typeof cost === "number" && Number.isFinite(cost) && cost >= 0 ? cost : null,
    };
    await Promise.resolve(options.onUsage(usage)).catch(() => undefined);
  }
  const choice = data?.choices?.[0];
  const content = choice?.message?.content;
  // A reply cut off at the token limit can still parse as JSON with its later fields missing.
  if (choice?.finish_reason === "length") throw new Error("The model ran out of room before finishing its answer");
  if (typeof content !== "string" || !content) throw new Error("OpenRouter returned no content");
  return content;
}

/** The JSON object in a model reply, tolerating code fences or prose around it. */
export function extractJsonObject(reply: string): Record<string, unknown> | null {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(reply.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
