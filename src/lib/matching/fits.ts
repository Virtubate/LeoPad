import "server-only";
import { getApplySettings } from "@/lib/apply/settings";
import { sql } from "@/lib/core/db";
import { buildFitMessages, buildScreenMessages, parseFitReview, parseScreen, sampleFitReview, type FitReview } from "./fit";
import { FORM_SOURCES } from "@/lib/apply/form-sources";
import { upNext } from "@/lib/apply/queue";
import { callOpenRouter, openRouterConfig } from "@/lib/ai/openrouter";
import { recordUsage } from "@/lib/core/usage";
import { redactContact } from "@/lib/core/privacy";
import { hasAiConsent } from "@/lib/profile/store";
import { LIMITS, release, reserve, usedToday } from "@/lib/core/quota";

export const BATCH_SIZE = 4;
/** Job titles per quick screen; only the ones it keeps get a full review. */
export const SCREEN_SIZE = 40;
export const DAILY_REVIEWS = LIMITS.fit;
/**
 * While fewer good fits are queued than the user applies to in a day, reviews keep going past
 * DAILY_REVIEWS up to this ceiling, which only guards against a runaway loop.
 */
export const REVIEW_CEILING = 600;
const SCREEN_CEILING = 120;
/** Reviews pause while the queue holds this many days of auto-applications, so AI spend isn't wasted on a backlog. */
export const BACKLOG_DAYS = 3;

export interface FitStatus {
  remaining: number;
  reviewedToday: number;
  available: boolean;
  consented: boolean;
  /** Auto-apply already has `BACKLOG_DAYS` of good fits ready to send. */
  backlogFull: boolean;
  /** Fewer good fits are ready to send than one day of applications, so the daily review cap is lifted. */
  short: boolean;
  /** How many reviews today allows: DAILY_REVIEWS, or REVIEW_CEILING while `short`. */
  cap: number;
}

/**
 * Open matches with no full review yet, best keyword score first and jobs auto-apply can send ahead
 * of the rest. "kept": the title screen kept them; "unscreened": the screen hasn't seen them.
 */
async function candidates(userId: string, which: "kept" | "unscreened", limit: number): Promise<{ key: string; title: string; company: string }[]> {
  const screen = which === "kept"
    ? "exists (select 1 from job_screens s where s.user_id = m.user_id and s.job_key = m.job_key and s.keep)"
    : "not exists (select 1 from job_screens s where s.user_id = m.user_id and s.job_key = m.job_key)";
  return sql<{ key: string; title: string; company: string }>(
    `select j.key, j.title, j.company from matches m
     join jobs j on j.key = m.job_key and j.active
     left join applications a on a.user_id = m.user_id and a.job_key = m.job_key
     where m.user_id = $1 and (a.status is null or a.status = 'saved')
       and not exists (select 1 from job_fits f where f.user_id = m.user_id and f.job_key = m.job_key)
       and ${screen}
     order by (j.source = any($3::text[])) desc, m.score desc limit $2`,
    [userId, limit, [...FORM_SOURCES]],
  );
}

async function countCandidates(userId: string): Promise<number> {
  const [row] = await sql<{ n: number }>(
    `select count(*)::int as n from matches m
     join jobs j on j.key = m.job_key and j.active
     left join applications a on a.user_id = m.user_id and a.job_key = m.job_key
     where m.user_id = $1 and (a.status is null or a.status = 'saved')
       and not exists (select 1 from job_fits f where f.user_id = m.user_id and f.job_key = m.job_key)
       and not exists (select 1 from job_screens s where s.user_id = m.user_id and s.job_key = m.job_key and not s.keep)`,
    [userId],
  );
  return row?.n ?? 0;
}

/** Runs the quick title screen over the next unscreened matches. Returns how many titles it judged. */
async function screenNext(userId: string, resumeText: string, years: number, short: boolean): Promise<number> {
  const jobs = await candidates(userId, "unscreened", SCREEN_SIZE);
  if (!jobs.length) return 0;
  const ai = openRouterConfig("review");
  let keep: Set<number> | null = new Set(jobs.map((_, i) => i));
  if (ai) {
    if (!(await reserve(userId, "screen", 1, short ? SCREEN_CEILING : LIMITS.screen))) return 0;
    const [profile] = await sql<{ titles: string[] | null }>(
      "select array(select jsonb_array_elements_text(data->'targetTitles')) as titles from profiles where user_id = $1",
      [userId],
    );
    try {
      keep = parseScreen(
        await callOpenRouter(ai.apiKey, ai.model, buildScreenMessages({ targetTitles: profile?.titles ?? [], yearsExperience: years, resumeText, jobs }), { maxTokens: 6000, timeoutMs: 80_000, onUsage: recordUsage(userId, "screen") }),
        jobs.length,
      );
    } catch {
      keep = null;
    }
    if (!keep) {
      await release(userId, "screen", 1);
      return 0;
    }
  }
  await sql(
    `insert into job_screens (user_id, job_key, keep)
     select $1, k, k = any($3::text[]) from unnest($2::text[]) k
     on conflict (user_id, job_key) do update set keep = excluded.keep, created_at = now()`,
    [userId, jobs.map((j) => j.key), jobs.filter((_, i) => keep!.has(i)).map((j) => j.key)],
  );
  return jobs.length;
}

export async function fitStatus(userId: string): Promise<FitStatus> {
  const [remaining, reviewedToday, consented, settings] = await Promise.all([
    countCandidates(userId),
    usedToday(userId, "fit"),
    hasAiConsent(userId),
    getApplySettings(userId),
  ]);
  const available = openRouterConfig() !== null || process.env.NODE_ENV !== "production";
  // Only jobs auto-apply can send now count: one on hold after a failure or waiting on an answer
  // isn't supply, and counting it once let the queue run dry while reviews idled.
  const ready = (await upNext(userId, settings.minVerdict, settings.dailyLimit * BACKLOG_DAYS)).length;
  const backlogFull = settings.enabled && ready >= settings.dailyLimit * BACKLOG_DAYS;
  const short = settings.enabled && ready < settings.dailyLimit;
  return { remaining, reviewedToday, available, consented, backlogFull, short, cap: short ? REVIEW_CEILING : DAILY_REVIEWS };
}

/** Reviews the next few unreviewed top matches against the user's resume. */
export async function reviewNextBatch(userId: string): Promise<{ reviewed: number; failed: number } & FitStatus> {
  const before = await fitStatus(userId);
  const { cap } = before;
  if (!before.available || !before.consented || before.backlogFull || before.remaining === 0 || before.reviewedToday >= cap) {
    return { reviewed: 0, failed: 0, ...before };
  }
  const [profile] = await sql<{ resume_text: string | null; years: number | null }>(
    "select resume_text, (data->>'yearsExperience')::real as years from profiles where user_id = $1",
    [userId],
  );
  if (!profile?.resume_text) return { reviewed: 0, failed: 0, ...before, available: false };

  const ai = openRouterConfig("review");
  const resumeText = ai ? redactContact(profile.resume_text) : profile.resume_text;
  let wanted = await candidates(userId, "kept", BATCH_SIZE);
  // Screen more titles until there's a full batch to review or nothing left to screen.
  for (let i = 0; i < 3 && wanted.length < BATCH_SIZE; i++) {
    if (!(await screenNext(userId, resumeText, profile.years ?? 0, before.short))) break;
    wanted = await candidates(userId, "kept", BATCH_SIZE);
  }
  if (!wanted.length) return { reviewed: 0, failed: 0, ...(await fitStatus(userId)) };
  const granted = ai ? await reserve(userId, "fit", wanted.length, cap) : wanted.length;
  const keys = wanted.slice(0, granted).map((j) => j.key);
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
        review = parseFitReview(await callOpenRouter(ai.apiKey, model, buildFitMessages(input), { maxTokens: 6000, timeoutMs: 80_000, onUsage: recordUsage(userId, "fit") }));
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
  await sql("delete from job_screens where user_id = $1", [userId]);
}
