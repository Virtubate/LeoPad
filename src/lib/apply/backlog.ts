import "server-only";
import { agentStatus } from "@/lib/agent/status";
import { queueDay, retryAt } from "./top";
import { COMPANY_CAP, companyWait } from "./company-cap";
import { queueState } from "./queue";
import { sql } from "@/lib/core/db";
import { fitStatus } from "@/lib/matching/fits";
import { formSource, PAUSED_SOURCES, TRIAL_REASON } from "./form-sources";
import { trialSources } from "./forms";

export interface BacklogItem {
  jobKey: string;
  title: string;
  company: string;
  source: string;
  url: string;
  /** The job posting, for reading what the job is. */
  postingUrl: string;
  verdict: string;
  pinned: boolean;
  /** Why the job is in this section, from its latest attempt. */
  reason: string | null;
  /** When auto-apply tries it again (on hold only). */
  retryAt: string | null;
  /**
   * On hold for its company and not for itself. "cap": auto-apply's own limit per company, which
   * "Apply now" may go past. "refused": the employer said the person reached its limit.
   */
  companyLimit?: "cap" | "refused";
  /** Days from today auto-apply should reach it (up next only); null when auto-apply is off. */
  day: number | null;
}

export interface Backlog {
  enabled: boolean;
  pausedUntil: string | null;
  dailyLimit: number;
  sentToday: number;
  /** The most auto-apply sends one company, and over how many days. */
  companyCap: { count: number; days: number };
  queue: BacklogItem[];
  waiting: BacklogItem[];
  manual: BacklogItem[];
  onHold: BacklogItem[];
  questions: { label: string; company: string | null }[];
  openQuestions: number;
  reviews: { unreviewed: number; backlogFull: boolean; reviewedToday: number; dailyReviews: number };
}

const SITE: Record<string, string> = { greenhouse: "Greenhouse", ashby: "Ashby", lever: "Lever" };

/** Every good or strong fit sorted into what auto-apply sends next, what waits on the user, and what it can't send. */
export async function getBacklog(userId: string): Promise<Backlog> {
  const status = await agentStatus(userId);
  const verdicts = status.minVerdict === "strong" ? ["strong"] : ["strong", "good"];
  const [state, rows, questions, fits] = await Promise.all([
    queueState(userId, status.minVerdict),
    sql<{
      job_key: string; title: string; company: string; source: string; url: string; apply_url: string; verdict: string;
      pinned: boolean; last_status: string | null; last_reason: string | null; last_at: Date | null; answers_at: Date; failures: number;
    }>(
      `select f.job_key, j.title, j.company, j.source, j.url, j.apply_url, f.verdict, f.pinned_at is not null as pinned,
         t.status as last_status, t.reason as last_reason, t.created_at as last_at,
         (select count(*)::int from apply_attempts x where x.user_id = f.user_id and x.job_key = f.job_key and x.mode = 'submit'
          and x.status = 'failed' and x.created_at > now() - interval '7 days') as failures,
         greatest(coalesce((select max(q.answered_at) from application_questions q where q.user_id = f.user_id and q.source = 'user'), 'epoch'),
                  coalesce((select p.updated_at from application_profiles p where p.user_id = f.user_id), 'epoch')) as answers_at
       from job_fits f
       join jobs j on j.key = f.job_key and j.active
       left join applications a on a.user_id = f.user_id and a.job_key = f.job_key
       left join apply_settings s on s.user_id = f.user_id
       left join lateral (
         select t.status, t.reason, t.created_at from apply_attempts t
         where t.user_id = f.user_id and t.job_key = f.job_key and t.mode = 'submit' and t.status in ('skipped', 'failed', 'needs_answers')
         order by t.created_at desc limit 1
       ) t on true
       where f.user_id = $1 and f.verdict = any($2::text[])
         and not exists (select 1 from unnest(coalesce(s.skip_companies, '{}')) c where lower(j.company) = lower(c))
         and (cardinality(coalesce(s.only_companies, '{}')) = 0 or exists (select 1 from unnest(s.only_companies) c where lower(j.company) = lower(c)))
         and (a.status is null or a.status = 'saved')
       order by f.score desc`,
      [userId, verdicts],
    ),
    sql<{ label: string; company: string | null }>(
      `select q.label, j.company from application_questions q left join jobs j on j.key = q.first_job_key
       where q.user_id = $1 and q.answer is null order by q.created_at limit 10`,
      [userId],
    ),
    fitStatus(userId),
  ]);

  const queued = state.queue.slice(0, 500);
  const byKey = new Map(rows.map((r) => [r.job_key, r]));
  const item = (r: (typeof rows)[number], extra: Partial<BacklogItem> = {}): BacklogItem => ({
    jobKey: r.job_key, title: r.title, company: r.company, source: r.source, url: r.apply_url || r.url, postingUrl: r.url || r.apply_url,
    verdict: r.verdict, pinned: r.pinned, reason: null, retryAt: null, day: null, ...extra,
  });

  const paused = status.pausedUntil !== null && new Date(status.pausedUntil) > new Date();
  const roomToday = paused ? 0 : Math.max(0, status.dailyLimit - status.sentToday);
  const queue = queued.flatMap((q, i) => {
    const r = byKey.get(q.jobKey);
    return r ? [item(r, { day: status.enabled ? queueDay(i, status.dailyLimit, roomToday) : null })] : [];
  });

  const inQueue = new Set(queued.map((q) => q.jobKey));
  const waiting: BacklogItem[] = [];
  const manual: BacklogItem[] = [];
  const trial = trialSources();
  const onHold: BacklogItem[] = [];
  for (const r of rows) {
    if (inQueue.has(r.job_key)) continue;
    const at = r.last_at ? new Date(r.last_at) : null;
    if (!formSource(r.job_key)) {
      manual.push(item(r, { reason: (trial.includes(r.source) ? TRIAL_REASON : PAUSED_SOURCES[r.source]) ?? `LeoPad can't fill ${SITE[r.source] ?? r.source} forms yet.` }));
    } else if (state.rooms.get(r.company.toLowerCase())?.refused) {
      // Before anything the job's own attempts say: the employer's answer covers every job it has.
      const room = state.rooms.get(r.company.toLowerCase())!;
      onHold.push(item(r, { reason: companyWait(r.company, room, 0), retryAt: room.opensAt?.toISOString() ?? null, companyLimit: "refused" }));
    } else if (state.waiting.has(r.job_key)) {
      const { room, ahead } = state.waiting.get(r.job_key)!;
      onHold.push(item(r, { reason: companyWait(r.company, room, ahead), retryAt: room.opensAt?.toISOString() ?? null, companyLimit: "cap" }));
    } else if (r.last_status === "failed" && r.failures >= 2 && /yourself/i.test(r.last_reason ?? "")) {
      // Blocked more than once: quicker for the user to send than to wait for the next try.
      manual.push(item(r, { reason: r.last_reason }));
    } else if (r.last_status === "needs_answers" && at && at > new Date(r.answers_at)) {
      waiting.push(item(r, { reason: r.last_reason }));
    } else if ((r.last_status === "failed" || r.last_status === "skipped") && at) {
      onHold.push(item(r, { reason: r.last_reason, retryAt: retryAt(r.last_status, at, r.failures, r.last_reason).toISOString() }));
    } else {
      onHold.push(item(r, { reason: "Waiting for the next run." }));
    }
  }

  return {
    enabled: status.enabled,
    pausedUntil: paused ? status.pausedUntil : null,
    dailyLimit: status.dailyLimit,
    sentToday: status.sentToday,
    companyCap: COMPANY_CAP,
    queue,
    waiting,
    manual,
    onHold,
    questions,
    openQuestions: status.questionsWaiting,
    reviews: { unreviewed: fits.remaining, backlogFull: fits.backlogFull, reviewedToday: fits.reviewedToday, dailyReviews: fits.cap },
  };
}

/**
 * Moves a fit to the front of the queue, or back to its place by score. Moving a job that is on
 * hold to the front also ends its hold (`upNext` only counts attempts made after the move).
 */
export async function pinFit(userId: string, jobKey: string, pinned: boolean): Promise<boolean> {
  const rows = await sql<{ job_key: string }>(
    "update job_fits set pinned_at = case when $3 then now() else null end where user_id = $1 and job_key = $2 returning job_key",
    [userId, jobKey, pinned],
  );
  return rows.length > 0;
}
