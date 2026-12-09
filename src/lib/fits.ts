import "server-only";
import { sql } from "./db";
import { buildFitMessages, parseFitReview, sampleFitReview, type FitReview } from "./fit";
import { callOpenRouter, openRouterConfig } from "./openrouter";
import { redactContact } from "./privacy";
import { hasAiConsent } from "./profiles-store";
import { LIMITS, release, reserve, usedToday } from "./quota";

/** Only the best keyword matches get a full review; the rest are unlikely to be worth applying to. */
export const REVIEW_POOL = 60;
export const BATCH_SIZE = 4;
export const DAILY_REVIEWS = LIMITS.fit;

export interface FitStatus {
  remaining: number;
  reviewedToday: number;
  available: boolean;
  consented: boolean;
}

async function pendingKeys(userId: string, limit: number): Promise<string[]> {
  const rows = await sql<{ job_key: string }>(
    `select p.job_key from (
       select m.job_key, m.score from matches m
       join jobs j on j.key = m.job_key and j.active
       left join applications a on a.user_id = m.user_id and a.job_key = m.job_key
       where m.user_id = $1 and (a.status is null or a.status = 'saved')
       order by m.score desc limit ${REVIEW_POOL}
     ) p
     where not exists (select 1 from job_fits f where f.user_id = $1 and f.job_key = p.job_key)
     order by p.score desc limit $2`,
    [userId, limit],
  );
  return rows.map((r) => r.job_key);
}

export async function fitStatus(userId: string): Promise<FitStatus> {
  const [pending, reviewedToday, consented] = await Promise.all([
    pendingKeys(userId, REVIEW_POOL),
    usedToday(userId, "fit"),
    hasAiConsent(userId),
  ]);
  const available = openRouterConfig() !== null || process.env.NODE_ENV !== "production";
  return { remaining: pending.length, reviewedToday, available, consented };
}

/** Reviews the next few unreviewed top matches against the user's resume. */
export async function reviewNextBatch(userId: string): Promise<{ reviewed: number; failed: number } & FitStatus> {
  const before = await fitStatus(userId);
  if (!before.available || !before.consented || before.remaining === 0 || before.reviewedToday >= DAILY_REVIEWS) {
    return { reviewed: 0, failed: 0, ...before };
  }
  const [profile] = await sql<{ resume_text: string | null; years: number | null }>(
    "select resume_text, (data->>'yearsExperience')::real as years from profiles where user_id = $1",
    [userId],
  );
  if (!profile?.resume_text) return { reviewed: 0, failed: 0, ...before, available: false };

  const ai = openRouterConfig();
  const wanted = await pendingKeys(userId, BATCH_SIZE);
  const granted = ai ? await reserve(userId, "fit", wanted.length) : wanted.length;
  const keys = wanted.slice(0, granted);
  const resumeText = ai ? redactContact(profile.resume_text) : profile.resume_text;
  const jobs = await sql<{ key: string; title: string; company: string; description: string }>(
    "select key, title, company, description from jobs where key = any($1::text[])",
    [keys],
  );
  const results = await Promise.allSettled(
    jobs.map(async (job) => {
      const input = { resumeText, yearsExperience: profile.years ?? 0, job };
      let review: FitReview | null;
      let model: string;
      if (ai) {
        model = ai.model;
        review = parseFitReview(await callOpenRouter(ai.apiKey, model, buildFitMessages(input), { maxTokens: 1500, timeoutMs: 80_000 }));
        if (!review) throw new Error("unusable reply");
      } else {
        model = "sample";
        review = sampleFitReview(input);
      }
      await sql(
        `insert into job_fits (user_id, job_key, score, verdict, summary, requirements, gaps, model)
         values ($1, $2, $3, $4, $5, $6, $7, $8)
         on conflict (user_id, job_key) do update set score = excluded.score, verdict = excluded.verdict,
           summary = excluded.summary, requirements = excluded.requirements, gaps = excluded.gaps,
           model = excluded.model, created_at = now()`,
        [userId, job.key, review.score, review.verdict, review.summary, JSON.stringify(review.requirements), review.gaps, model],
      );
    }),
  );
  const reviewed = results.filter((r) => r.status === "fulfilled").length;
  if (ai) await release(userId, "fit", keys.length - reviewed);
  return { reviewed, failed: results.length - reviewed, ...(await fitStatus(userId)) };
}

export async function clearFits(userId: string): Promise<void> {
  await sql("delete from job_fits where user_id = $1", [userId]);
}
