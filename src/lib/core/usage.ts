import "server-only";
import type { AiUsage } from "@/lib/ai/openrouter";
import { sql } from "./db";

/** What an AI call was for. The admin's usage table groups by these. */
export const USAGE_KINDS = {
  tailor: "Resume and cover letter",
  letter_fix: "Cover letter fixes",
  fit: "Fit reviews",
  screen: "Title screening",
  answer: "Form answers",
  resume: "Reading the resume",
  ask: "Ask LeoPad",
} as const;
export type UsageKind = keyof typeof USAGE_KINDS;

/**
 * For `callOpenRouter`'s `onUsage`: saves what one AI call used and cost, against the user it
 * was made for. Keeping this record never stops the call it describes.
 */
export function recordUsage(userId: string | null, kind: UsageKind): (usage: AiUsage) => Promise<void> {
  return async (usage) => {
    await sql(
      "insert into ai_usage (user_id, kind, model, prompt_tokens, completion_tokens, cost_usd) values ($1, $2, $3, $4, $5, $6)",
      [userId, kind, usage.model, usage.promptTokens, usage.completionTokens, usage.costUsd],
    ).catch((e: unknown) => console.error("recording AI usage failed:", e instanceof Error ? e.message : e));
  };
}

/** Saves how long a browser was open to fill a form for the user. */
export async function recordBrowser(userId: string, jobKey: string, openedAt: number, proxied: boolean): Promise<void> {
  await sql("insert into browser_usage (user_id, job_key, seconds, proxied) values ($1, $2, $3, $4)", [
    userId,
    jobKey,
    Math.max(1, Math.round((Date.now() - openedAt) / 1000)),
    proxied,
  ]).catch((e: unknown) => console.error("recording browser usage failed:", e instanceof Error ? e.message : e));
}
