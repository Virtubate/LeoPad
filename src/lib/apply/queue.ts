import "server-only";
import { sql } from "@/lib/core/db";
import { COMPANY_MEMORY_DAYS, companyRoom, limitRefusal, type CompanyRecord, type CompanyRoom } from "./company-cap";
import { FORM_SOURCES } from "./form-sources";
import { HOLD } from "./top";

export interface QueuedJob {
  jobKey: string;
  title: string;
  company: string;
  url: string;
  verdict: string;
  score: number;
  pinned: boolean;
}

/** The queue, and the jobs that would be in it but for their company's limit. */
export interface QueueState {
  queue: QueuedJob[];
  /** By job key: the company's room, and how many better fits at the company are ahead. */
  waiting: Map<string, { room: CompanyRoom; ahead: number }>;
  /** By company name in lower case, for every company the person applied to or was refused by. */
  rooms: Map<string, CompanyRoom>;
}

/** The best job auto-apply should try next for a user, or null. */
export async function nextJob(userId: string, minVerdict: string): Promise<string | null> {
  return (await upNext(userId, minVerdict, 1))[0]?.jobKey ?? null;
}

/** The jobs auto-apply will try next, best fit first (`queueState`). */
export async function upNext(userId: string, minVerdict: string, limit: number): Promise<QueuedJob[]> {
  return (await queueState(userId, minVerdict)).queue.slice(0, limit);
}

/**
 * How much room each company has for this person (`companyRoom`): from the applications that went
 * out, by LeoPad or marked applied by hand, and from the employer's own refusals. Only a refusal
 * the employer itself gave counts (it has a browser session), not the skips LeoPad recorded after it.
 */
export async function companyRooms(userId: string): Promise<Map<string, CompanyRoom>> {
  const [sent, refusals] = await Promise.all([
    sql<{ company: string; applied_at: Date }>(
      `select lower(company) as company, applied_at from applications
       where user_id = $1 and applied_at > now() - make_interval(days => $2)`,
      [userId, COMPANY_MEMORY_DAYS],
    ),
    sql<{ company: string; name: string; reason: string; created_at: Date }>(
      `select lower(j.company) as company, j.company as name, t.reason, t.created_at from apply_attempts t join jobs j on j.key = t.job_key
       where t.user_id = $1 and t.mode = 'submit' and t.status in ('skipped', 'failed') and t.browser_session is not null
         and t.reason ilike '%limit%' and t.created_at > now() - make_interval(days => $2)
       order by t.created_at desc`,
      [userId, COMPANY_MEMORY_DAYS],
    ),
  ]);
  const records = new Map<string, CompanyRecord>();
  const record = (company: string) => records.get(company) ?? records.set(company, { sent: [], refusal: null }).get(company)!;
  for (const row of sent) record(row.company).sent.push(new Date(row.applied_at));
  for (const row of refusals) {
    const refusal = limitRefusal(row.name, row.reason);
    // Newest first, so the first one found for a company is its latest.
    if (refusal && !record(row.company).refusal) record(row.company).refusal = { at: new Date(row.created_at), ...refusal };
  }
  const now = new Date();
  return new Map([...records].map(([company, r]) => [company, companyRoom(r, now)]));
}

/**
 * The jobs auto-apply will try next, best fit first. A skipped job waits a week. A failed one
 * comes back after a few hours (one hour when a captcha stopped it), and after three days once it
 * has failed twice in a week (`HOLD`).
 * One held for answers comes back when the user answers a question or edits Settings, and every
 * six hours in case the form changed. Dry runs don't count. Moving a job to the top ends its wait:
 * only attempts made after the move hold it, so one that fails again waits again.
 *
 * A company gets only as many places in the queue as it has room for (`COMPANY_CAP`), and they go
 * to its best fits, pinned ones first. The rest wait, and move up when one ahead of them drops out.
 */
export async function queueState(userId: string, minVerdict: string): Promise<QueueState> {
  const verdicts = minVerdict === "strong" ? ["strong"] : ["strong", "good"];
  const [rows, rooms] = await Promise.all([
    sql<{ job_key: string; title: string; company: string; url: string; verdict: string; score: number; pinned: boolean }>(
      `select f.job_key, j.title, j.company, coalesce(nullif(j.url, ''), j.apply_url) as url, f.verdict, f.score, f.pinned_at is not null as pinned from job_fits f
       join jobs j on j.key = f.job_key and j.active and j.source = any($3::text[])
       left join applications a on a.user_id = f.user_id and a.job_key = f.job_key
       left join apply_settings s on s.user_id = f.user_id
       where f.user_id = $1 and f.verdict = any($2::text[])
         and not exists (select 1 from unnest(coalesce(s.skip_companies, '{}')) c where lower(j.company) = lower(c))
         and (cardinality(coalesce(s.only_companies, '{}')) = 0 or exists (select 1 from unnest(s.only_companies) c where lower(j.company) = lower(c)))
         and (a.status is null or a.status = 'saved')
         and not exists (select 1 from apply_attempts t where t.user_id = f.user_id and t.job_key = f.job_key and t.mode = 'submit'
                         and t.created_at > coalesce(f.pinned_at, 'epoch')
                         and ((t.status = 'skipped' and t.created_at > now() - make_interval(days => ${HOLD.skippedDays}))
                           or (t.status = 'failed' and t.created_at > now() - make_interval(hours => case when t.reason ilike '%captcha%' then ${HOLD.captchaHours} else ${HOLD.firstFailureHours} end))
                           or (t.status = 'failed' and t.created_at > now() - make_interval(days => ${HOLD.failedDays})
                               and (select count(*) from apply_attempts x where x.user_id = t.user_id and x.job_key = t.job_key
                                    and x.mode = 'submit' and x.status = 'failed' and x.created_at > now() - interval '7 days') >= 2)
                           or (t.status = 'needs_answers' and t.created_at > greatest(
                                 now() - interval '6 hours',
                                 coalesce((select max(q.answered_at) from application_questions q
                                           where q.user_id = f.user_id and q.source = 'user'), 'epoch'),
                                 coalesce((select p.updated_at from application_profiles p where p.user_id = f.user_id), 'epoch')))))
       order by f.pinned_at desc nulls last, f.score desc`,
      [userId, verdicts, [...FORM_SOURCES]],
    ),
    companyRooms(userId),
  ]);
  const open = companyRoom({ sent: [], refusal: null });
  const queued = new Map<string, number>();
  const queue: QueuedJob[] = [];
  const waiting: QueueState["waiting"] = new Map();
  for (const r of rows) {
    const company = r.company.toLowerCase();
    const room = rooms.get(company) ?? open;
    const ahead = queued.get(company) ?? 0;
    if (ahead >= room.room) {
      waiting.set(r.job_key, { room, ahead });
      continue;
    }
    queued.set(company, ahead + 1);
    queue.push({ jobKey: r.job_key, title: r.title, company: r.company, url: r.url, verdict: r.verdict, score: r.score, pinned: r.pinned });
  }
  return { queue, waiting, rooms };
}
