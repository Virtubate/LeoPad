import "server-only";
import { EMPTY_APPLICATION_PROFILE, type ApplicationProfile } from "./application-profile";
import { getApplicationProfile, saveApplicationProfile } from "./application-store";
import { sql } from "@/lib/core/db";
import { callOpenRouter, openRouterConfig } from "@/lib/ai/openrouter";
import { recordUsage } from "@/lib/core/usage";
import { redactContact } from "@/lib/core/privacy";
import { getProfile, hasAiConsent, saveProfile } from "./store";
import { release, reserve } from "@/lib/core/quota";
import { applyResumeProfile, buildResumeProfileMessages, parseResumeProfile, sanitizeResumeProfile, type ResumeProfile } from "./resume-profile";
import { syncSearchProfile, type ResumeReading } from "./settings";

export async function getResumeProfile(userId: string): Promise<{ profile: ResumeProfile; readAt: string } | null> {
  const [row] = await sql<{ resume_profile: Record<string, unknown> | null; resume_profile_at: Date | null }>(
    "select resume_profile, resume_profile_at from profiles where user_id = $1",
    [userId],
  );
  if (!row?.resume_profile) return null;
  return { profile: sanitizeResumeProfile(row.resume_profile), readAt: new Date(row.resume_profile_at ?? Date.now()).toISOString() };
}

/** What the reading offers for the application answers, for onboarding to fill in; null until the resume has been read. */
export async function resumeReading(userId: string): Promise<ResumeReading | null> {
  const read = await getResumeProfile(userId);
  if (!read) return null;
  return {
    readAt: read.readAt,
    background: applyResumeProfile(structuredClone(EMPTY_APPLICATION_PROFILE), read.profile).background,
    location: read.profile.location,
  };
}

/**
 * Stores the structured resume and carries it into the profiles: the current job, former
 * employers and education where they're empty, and years of experience from the work history.
 */
export async function saveResumeProfile(userId: string, profile: ResumeProfile): Promise<ApplicationProfile["background"] | null> {
  await sql("update profiles set resume_profile = $2, resume_profile_at = now() where user_id = $1", [userId, JSON.stringify(profile)]);
  const app = await getApplicationProfile(userId);
  if (!app) return null;
  const updated = applyResumeProfile(app, profile);
  await saveApplicationProfile(userId, updated);
  const search = await getProfile(userId);
  if (search) await saveProfile(userId, syncSearchProfile(search.profile, updated));
  return updated.background;
}

/** Has the AI read the uploaded resume into a structured profile. */
export async function readResume(userId: string): Promise<{ profile: ResumeProfile; background: ApplicationProfile["background"] | null } | { error: string; status: number }> {
  const ai = openRouterConfig();
  if (!ai) return { error: "AI isn't set up.", status: 503 };
  if (!(await hasAiConsent(userId))) return { error: "Turn on AI features in Settings first.", status: 403 };
  const [row] = await sql<{ resume_text: string | null }>("select resume_text from profiles where user_id = $1", [userId]);
  if (!row?.resume_text) return { error: "Upload your resume first.", status: 409 };
  if (!(await reserve(userId, "resume"))) return { error: "LeoPad has read your resume enough times today. Try again tomorrow.", status: 429 };
  const text = redactContact(row.resume_text);
  let profile: ResumeProfile | null = null;
  try {
    profile = parseResumeProfile(await callOpenRouter(ai.apiKey, ai.model, buildResumeProfileMessages(text), { maxTokens: 6000, timeoutMs: 120_000, onUsage: recordUsage(userId, "resume") }), text);
  } catch {
    profile = null;
  }
  if (!profile) {
    await release(userId, "resume", 1);
    return { error: "LeoPad couldn't read the resume this time. Try again.", status: 502 };
  }
  return { profile, background: await saveResumeProfile(userId, profile) };
}
