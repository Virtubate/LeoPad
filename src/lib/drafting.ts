import "server-only";
import type { ApplicationProfile } from "./application-profile";
import { sql } from "./db";
import { buildDraftMessages, parseDrafts } from "./draft-answers";
import { callOpenRouter, openRouterConfig } from "./openrouter";
import { redactContact } from "./privacy";
import { getProfile, hasAiConsent } from "./profiles-store";
import { release, reserve } from "./quota";

/**
 * AI-written answers to a form's open-ended free-text questions ("Why this company?"), keyed by
 * the question label. Questions the AI declines are left out, so they are asked to the user.
 */
export async function draftAnswers(
  userId: string,
  job: { title: string; company: string; description: string },
  profile: ApplicationProfile,
  labels: string[],
): Promise<Map<string, string>> {
  const drafted = new Map<string, string>();
  const ai = openRouterConfig();
  if (!labels.length || !ai || !(await hasAiConsent(userId))) return drafted;
  const [row] = await sql<{ resume_text: string | null }>("select resume_text from profiles where user_id = $1", [userId]);
  if (!row?.resume_text) return drafted;
  if (!(await reserve(userId, "answer"))) return drafted;
  try {
    const reply = await callOpenRouter(
      ai.apiKey,
      ai.model,
      buildDraftMessages({
        fullName: (await getProfile(userId))?.profile.fullName ?? "",
        about: profile.background.about,
        resumeText: redactContact(row.resume_text),
        job,
        questions: labels,
      }),
      { timeoutMs: 60_000, maxTokens: 3000 },
    );
    parseDrafts(reply, labels.length).forEach((answer, i) => {
      if (answer) drafted.set(labels[i], answer);
    });
  } catch (e) {
    console.error("answer drafting failed:", e instanceof Error ? e.message : e);
    await release(userId, "answer", 1);
  }
  return drafted;
}
