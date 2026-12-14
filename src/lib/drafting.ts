import "server-only";
import type { ApplicationProfile } from "./application-profile";
import { sql } from "./db";
import { buildChoiceMessages, buildDraftMessages, parseChoices, parseDrafts, type ChoiceQuestion } from "./draft-answers";
import { callOpenRouter, openRouterConfig } from "./openrouter";
import { redactContact } from "./privacy";
import { getProfile, hasAiConsent } from "./profiles-store";
import { release, reserve } from "./quota";
import type { FormQuestion } from "./answers";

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

/** What the AI may know about the candidate when answering form questions; no address, email, phone or demographics. */
function candidateFacts(p: ApplicationProfile): string {
  return JSON.stringify({
    location: { city: p.contact.city, state: p.contact.state, country: p.contact.country },
    links: p.links,
    workAuthorization: p.workAuth,
    preferences: p.preferences,
    background: { ...p.background, about: undefined },
    standard: p.standard,
  });
}

/**
 * Answers the questions no rule or saved answer covered (choices and short facts), keyed by the
 * question label. Questions the AI can't answer from what it knows are left out, so they are asked to the user.
 */
export async function answerQuestions(
  userId: string,
  job: { title: string; company: string },
  profile: ApplicationProfile,
  questions: FormQuestion[],
): Promise<Map<string, string>> {
  const answered = new Map<string, string>();
  const ai = openRouterConfig("review");
  if (!questions.length || !ai || !(await hasAiConsent(userId))) return answered;
  const [row] = await sql<{ resume_text: string | null }>("select resume_text from profiles where user_id = $1", [userId]);
  const saved = await sql<{ label: string; answer: string }>(
    "select label, answer from application_questions where user_id = $1 and answer is not null order by answered_at desc nulls last limit 80",
    [userId],
  );
  if (!(await reserve(userId, "answer"))) return answered;
  const asked: ChoiceQuestion[] = questions.map((q) => ({ label: q.label, options: q.options }));
  try {
    const reply = await callOpenRouter(
      ai.apiKey,
      ai.model,
      buildChoiceMessages({
        facts: candidateFacts(profile),
        savedAnswers: saved.map((s) => ({ question: s.label, answer: s.answer })),
        resumeText: redactContact(row?.resume_text ?? ""),
        job,
        questions: asked,
      }),
      { timeoutMs: 60_000, maxTokens: 6000 },
    );
    parseChoices(reply, asked).forEach((answer, i) => {
      if (answer) answered.set(asked[i].label, answer);
    });
  } catch (e) {
    console.error("answering questions failed:", e instanceof Error ? e.message : e);
    await release(userId, "answer", 1);
  }
  return answered;
}
