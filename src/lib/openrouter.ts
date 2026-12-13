export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

export const DEFAULT_MODEL = "x-ai/grok-4.7";

/** The key and model to use, or null when no key is configured. */
export function openRouterConfig(): { apiKey: string; model: string } | null {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return null;
  return { apiKey, model: process.env.OPENROUTER_MODEL?.trim() || DEFAULT_MODEL };
}

export class OutOfCreditsError extends Error {
  constructor() {
    super("The OpenRouter account is out of credits. Add credits at openrouter.ai/settings/credits.");
  }
}

export async function callOpenRouter(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  options: { maxTokens?: number; timeoutMs?: number } = {},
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
    }),
    signal: AbortSignal.timeout(options.timeoutMs ?? 90_000),
  });
  if (resp.status === 402) throw new OutOfCreditsError();
  if (!resp.ok) throw new Error(`OpenRouter returned HTTP ${resp.status}`);
  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error("OpenRouter returned no content");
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
