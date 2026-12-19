import "server-only";
import { accountOpen } from "@/lib/core/access";
import { sql } from "@/lib/core/db";
import { reviewNextBatch } from "@/lib/matching/fits";
import { jobsStatus, refreshBatch } from "@/lib/jobs/refresh";
import { computeMatches, matchesAreStale } from "@/lib/matching/matches";
import { isProfileReady } from "@/lib/profile/profile";
import { getProfile } from "@/lib/profile/store";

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
  while (Date.now() < refreshUntil) {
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
  for (const { user_id: userId } of users) {
    if (Date.now() > deadline) break;
    const saved = await getProfile(userId);
    if (!isProfileReady(saved?.profile ?? null)) continue;
    if (await matchesAreStale(userId)) {
      await computeMatches(userId, saved!.profile, { routine: true });
      result.usersRanked++;
    }
    // One batch normally; while the queue holds less than a day of applications, keep reviewing
    // until it's full or the run's time is up.
    for (let i = 0; i < 40 && Date.now() < deadline; i++) {
      const batch = await reviewNextBatch(userId);
      result.fitsReviewed += batch.reviewed;
      if (!batch.short || batch.reviewed === 0) break;
    }
  }
  return result;
}
