import "server-only";
import { sql } from "./db";
import { upNext } from "./autoapply/run";
import { getApplySettings } from "./autoapply/store";

export interface AgentStatus {
  enabled: boolean;
  dailyLimit: number;
  sentToday: number;
  recent: { company: string; title: string }[];
  upNext: { jobKey: string; title: string; company: string; verdict: string }[];
  questionsWaiting: number;
}

/** What the agent panel shows: whether auto-apply runs, today's count, recent and upcoming applications. */
export async function agentStatus(userId: string): Promise<AgentStatus> {
  const settings = await getApplySettings(userId);
  const [[sent], recent, next, [questions]] = await Promise.all([
    // The same rolling day the scheduler counts against the daily limit.
    sql<{ n: number }>(
      `select count(*)::int as n from apply_attempts
       where user_id = $1 and mode = 'submit' and status = 'submitted' and created_at > now() - interval '1 day'`,
      [userId],
    ),
    sql<{ company: string; title: string }>(
      `select company, title from applications where user_id = $1 and status in ('applied', 'interviewing', 'offer')
       order by coalesce(applied_at, updated_at) desc limit 8`,
      [userId],
    ),
    upNext(userId, settings.minVerdict, 4),
    sql<{ n: number }>("select count(*)::int as n from application_questions where user_id = $1 and answer is null", [userId]),
  ]);
  return {
    enabled: settings.enabled,
    dailyLimit: settings.dailyLimit,
    sentToday: sent?.n ?? 0,
    recent,
    upNext: next,
    questionsWaiting: questions?.n ?? 0,
  };
}
