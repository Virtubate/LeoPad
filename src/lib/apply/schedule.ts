import "server-only";
import { sql } from "@/lib/core/db";
import type { AttemptResult } from "./attempts";
import { nextJob } from "./queue";
import { applyToJob } from "./run";

/** How many jobs one step may go through when they end before a browser opens, and for how long. */
const MAX_TRIES = 5;
const QUICK_WINDOW_MS = 45_000;

/**
 * One scheduled step: the user who waited longest gets one application. A job that ends before a
 * browser opens (already applied, the form asks something only the user knows) costs seconds, so
 * the step moves on to the next job instead of waiting for the next run. `deadline` is when the
 * caller's own time runs out (epoch ms).
 */
export async function runScheduledStep(deadline?: number): Promise<{ userId: string | null; result: AttemptResult | null; tried: number }> {
  const users = await sql<{ user_id: string; daily_limit: number; min_verdict: string }>(
    `select s.user_id, s.daily_limit, s.min_verdict from apply_settings s
     join application_profiles p on p.user_id = s.user_id and p.complete
     where s.enabled and (s.paused_until is null or s.paused_until <= now())
       and (select count(*) from apply_attempts t where t.user_id = s.user_id and t.mode = 'submit'
            and t.status = 'submitted' and t.created_at > now() - interval '1 day') < s.daily_limit
     order by (select max(created_at) from apply_attempts t where t.user_id = s.user_id) asc nulls first`,
  );
  const started = Date.now();
  for (const user of users) {
    let result: AttemptResult | null = null;
    let tried = 0;
    while (tried < MAX_TRIES && Date.now() - started < QUICK_WINDOW_MS) {
      const jobKey = await nextJob(user.user_id, user.min_verdict);
      if (!jobKey) break;
      result = await applyToJob(user.user_id, jobKey, "submit", { deadline });
      tried++;
      if (result.usedBrowser || result.blocked) break;
    }
    if (result) return { userId: user.user_id, result, tried };
  }
  return { userId: null, result: null, tried: 0 };
}
