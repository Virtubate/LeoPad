import "server-only";
import { accountOpen } from "@/lib/core/access";
import { sql } from "@/lib/core/db";
import { reviewNextBatch } from "@/lib/matching/fits";
import { jobsStatus, refreshBatch } from "@/lib/jobs/refresh";
import { computeMatches, matchesAreStale } from "@/lib/matching/matches";
import { isProfileReady } from "@/lib/profile/profile";
import { getProfile } from "@/lib/profile/store";

/**
 * The most boards one run reads. Every board needs reading twice a day, which is about 150 an hour;
 * without a ceiling they all came due together and the last of 1,700 requests in two minutes were
 * turned away by the job site as too many.
 */
const BOARDS_PER_RUN = 300;
const MAX_REVIEW_ROUNDS = 40;

export interface DiscoverResult {
  boardsRefreshed: number;
  boardsRemaining: number;
  usersRanked: number;
  fitsReviewed: number;
}

/**
 * Does what an open dashboard would do, for every user with auto-apply on: refreshes stale
 * boards, re-ranks matches, and reviews the next few top matches. Stops starting new work
 * once `budgetMs` has passed, so the scheduler's request finishes in time.
 */
export async function discover(budgetMs: number): Promise<DiscoverResult> {
  const deadline = Date.now() + budgetMs;
  const result: DiscoverResult = { boardsRefreshed: 0, boardsRemaining: 0, usersRanked: 0, fitsReviewed: 0 };

  // Leave at least half the budget for ranking and reviews.
  const refreshUntil = deadline - budgetMs / 2;
  while (Date.now() < refreshUntil && result.boardsRefreshed < BOARDS_PER_RUN) {
    const batch = await refreshBatch(Math.min(40_000, refreshUntil - Date.now()));
    result.boardsRefreshed += batch.refreshed;
    result.boardsRemaining = batch.remaining;
    if (batch.busy || batch.refreshed === 0 || batch.remaining === 0) break;
  }
  if ((await jobsStatus()).activeJobs === 0) return result;

  const users = await sql<{ user_id: string }>(
    `select s.user_id from apply_settings s
     join application_profiles p on p.user_id = s.user_id and p.complete
     where s.enabled and ${accountOpen("s.user_id")} order by s.user_id`,
  );
  // Everyone's list is brought up to date before anyone's jobs are reviewed.
  const reviewing: string[] = [];
  for (const { user_id: userId } of users) {
    if (Date.now() > deadline) break;
    const saved = await getProfile(userId);
    if (!isProfileReady(saved?.profile ?? null)) continue;
    if (await matchesAreStale(userId)) {
      await computeMatches(userId, saved!.profile, { routine: true });
      result.usersRanked++;
    }
    reviewing.push(userId);
  }
  // Reviews go round the users a batch at a time. Each gets one batch; someone whose queue holds
  // less than a day of applications stays in for more, until it's full or the run's time is up.
  // Taking turns matters: one person short of good fits once used up the whole run, every run,
  // and the people after them were never ranked or reviewed.
  for (let round = 0; round < MAX_REVIEW_ROUNDS && reviewing.length > 0; round++) {
    for (const userId of [...reviewing]) {
      if (Date.now() > deadline) return result;
      const batch = await reviewNextBatch(userId);
      result.fitsReviewed += batch.reviewed;
      if (!batch.short || batch.reviewed === 0) reviewing.splice(reviewing.indexOf(userId), 1);
    }
  }
  return result;
}
