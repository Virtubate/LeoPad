import "server-only";
import { getApplySettings } from "./autoapply/store";
import { sql } from "./db";
import { buildFitMessages, parseFitReview, sampleFitReview, type FitReview } from "./fit";
import { FORM_SOURCES } from "./form-sources";
import { callOpenRouter, openRouterConfig } from "./openrouter";
import { redactContact } from "./privacy";
import { hasAiConsent } from "./profiles-store";
import { LIMITS, release, reserve, usedToday } from "./quota";

/** Only the best keyword matches get a full review; the rest are unlikely to be worth applying to. */
export const REVIEW_POOL = 200;
export const BATCH_SIZE = 4;
export const DAILY_REVIEWS = LIMITS.fit;
/** Reviews pause while the queue holds this many days of auto-applications, so AI spend isn't wasted on a backlog. */
export const BACKLOG_DAYS = 3;

export interface FitStatus {
  remaining: number;
  reviewedToday: number;
  available: boolean;
  consented: boolean;
  /** Auto-apply already has `BACKLOG_DAYS` of good fits waiting. */
  backlogFull: boolean;
}

async function pendingKeys(userId: string, limit: number): Promise<string[]> {
  const rows = await sql<{ job_key: string }>(
    `select p.job_key from (
       select m.job_key, m.score, j.source from matches m
       join jobs j on j.key = m.job_key and j.active
       left join applications a on a.user_id = m.user_id and a.job_key = m.job_key
       where m.user_id = $1 and (a.status is null or a.status = 'saved')
       order by m.score desc limit ${REVIEW_POOL}
     ) p
     where not exists (select 1 from job_fits f where f.user_id = $1 and f.job_key = p.job_key)
     order by (p.source = any($3::text[])) desc, p.score desc limit $2`,
    [userId, limit, [...FORM_SOURCES]],
  );
  return rows.map((r) => r.job_key);
}

export async function fitStatus(userId: string): Promise<FitStatus> {
  const [pending, reviewedToday, consented, settings] = await Promise.all([
    pendingKeys(userId, REVIEW_POOL),
    usedToday(userId, "fit"),
    hasAiConsent(userId),
    getApplySettings(userId),
  ]);
  const available = openRouterConfig() !== null || process.env.NODE_ENV !== "production";
  const backlogFull =
    settings.enabled && (await reviewSummary(userId, settings.minVerdict)).queued >= settings.dailyLimit * BACKLOG_DAYS;
  return { remaining: pending.length, reviewedToday, available, consented, backlogFull };
}

/** Reviews the next few unreviewed top matches against the user's resume. */
export async function reviewNextBatch(userId: string): Promise<{ reviewed: number; failed: number } & FitStatus> {
  const before = await fitStatus(userId);
  if (!before.available || !before.consented || before.backlogFull || before.remaining === 0 || before.reviewedToday >= DAILY_REVIEWS) {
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

export interface ReviewSummary {
  reviewed: number;
  /** Good or strong fits auto-apply can send, not applied to or skipped yet. */
  queued: number;
  /** Good or strong fits on job sites auto-apply doesn't handle yet. */
  manual: number;
}

export async function reviewSummary(userId: string, minVerdict: string): Promise<ReviewSummary> {
  const verdicts = minVerdict === "strong" ? ["strong"] : ["strong", "good"];
  const [row] = await sql<ReviewSummary>(
    `select count(*)::int as reviewed,
       (count(*) filter (where f.verdict = any($2::text[]) and j.active and j.source = any($3::text[])
                           and (a.status is null or a.status = 'saved')))::int as queued,
       (count(*) filter (where f.verdict = any($2::text[]) and j.active and not j.source = any($3::text[])
                           and (a.status is null or a.status = 'saved')))::int as manual
     from job_fits f join jobs j on j.key = f.job_key
     left join applications a on a.user_id = f.user_id and a.job_key = f.job_key
     where f.user_id = $1`,
    [userId, verdicts, [...FORM_SOURCES]],
  );
  return row ?? { reviewed: 0, queued: 0, manual: 0 };
}

export async function clearFits(userId: string): Promise<void> {
  await sql("delete from job_fits where user_id = $1", [userId]);
}
