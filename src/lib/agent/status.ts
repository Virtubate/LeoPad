import "server-only";
import { sql } from "@/lib/core/db";
import { upNext } from "@/lib/apply/queue";
import { haltView, type HaltView } from "@/lib/apply/recover";
import { getApplySettings } from "@/lib/apply/settings";
import { dayStart } from "@/lib/apply/top";
import { groupByJob, type OpenQuestion, type WaitingJob } from "@/lib/answers/question-groups";

export interface AgentStatus {
  enabled: boolean;
  dailyLimit: number;
  /** The daily limit is set by the admin and the user can't change it. */
  limitLocked: boolean;
  minVerdict: "strong" | "good";
  pausedUntil: string | null;
  timeZone: string;
  /** Applications submitted today, in the user's time zone. */
  sentToday: number;
  /** Why scheduled applications can't go out right now, or null. */
  stoppedReason: string | null;
  /** Why the watchdog paused all sending, or null. */
  haltedReason: string | null;
  /** The self-check that will resume sending: what it found last. Set while `haltedReason` is. */
  halt: HaltView | null;
  recent: { company: string; title: string }[];
  upNext: { jobKey: string; title: string; company: string; url: string; verdict: string }[];
  questionsWaiting: number;
  /** Applications on hold until the user answers, one per job. */
  waiting: WaitingJob[];
}

/** What the agent panel shows and controls: auto-apply state, today's count, recent and upcoming applications, open questions. */
export async function agentStatus(userId: string): Promise<AgentStatus> {
  const settings = await getApplySettings(userId);
  const halt = settings.haltedReason ? await haltView() : null;
  const [[sent], recent, next, [questions], open] = await Promise.all([
    // The same day the scheduler counts against the daily limit: today in the user's time zone.
    sql<{ n: number }>(
      `select count(*)::int as n from apply_attempts
       where user_id = $1 and mode = 'submit' and status = 'submitted' and created_at >= ${dayStart("$2::text")}`,
      [userId, settings.timeZone],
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
    limitLocked: settings.limitLocked,
    minVerdict: settings.minVerdict,
    pausedUntil: settings.pausedUntil,
    timeZone: settings.timeZone,
    sentToday: sent?.n ?? 0,
    stoppedReason: settings.stoppedReason,
    haltedReason: settings.haltedReason,
    halt,
    recent,
    upNext: next,
    questionsWaiting: questions?.n ?? 0,
    waiting: groupByJob(open),
  };
}
