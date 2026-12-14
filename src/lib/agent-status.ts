import "server-only";
import { sql } from "./db";
import { upNext } from "./autoapply/queue";
import { getApplySettings } from "./autoapply/store";
import { groupByJob, type OpenQuestion, type WaitingJob } from "./question-groups";

export interface AgentStatus {
  enabled: boolean;
  dailyLimit: number;
  minVerdict: "strong" | "good";
  pausedUntil: string | null;
  sentToday: number;
  recent: { company: string; title: string }[];
  upNext: { jobKey: string; title: string; company: string; verdict: string }[];
  questionsWaiting: number;
  /** Applications on hold until the user answers, one per job. */
  waiting: WaitingJob[];
}

/** What the agent panel shows and controls: auto-apply state, today's count, recent and upcoming applications, open questions. */
export async function agentStatus(userId: string): Promise<AgentStatus> {
  const settings = await getApplySettings(userId);
  const [[sent], recent, next, [questions], open] = await Promise.all([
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
    upNext(userId, settings.minVerdict, 5),
    sql<{ n: number }>("select count(*)::int as n from application_questions where user_id = $1 and answer is null", [userId]),
    sql<OpenQuestion>(
      `select q.id, q.label, q.options, q.first_job_key as "jobKey", j.company, j.title from application_questions q
       left join jobs j on j.key = q.first_job_key
       where q.user_id = $1 and q.answer is null order by q.created_at limit 60`,
      [userId],
    ),
  ]);
  return {
    enabled: settings.enabled,
    dailyLimit: settings.dailyLimit,
    minVerdict: settings.minVerdict,
    pausedUntil: settings.pausedUntil,
    sentToday: sent?.n ?? 0,
    recent,
    upNext: next,
    questionsWaiting: questions?.n ?? 0,
    waiting: groupByJob(open),
  };
}
