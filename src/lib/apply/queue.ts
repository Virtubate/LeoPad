import "server-only";
import { sql } from "@/lib/core/db";
import { FORM_SOURCES } from "./form-sources";
import { HOLD } from "./top";

/** The best job auto-apply should try next for a user, or null. */
export async function nextJob(userId: string, minVerdict: string): Promise<string | null> {
  return (await upNext(userId, minVerdict, 1))[0]?.jobKey ?? null;
}

/**
 * The jobs auto-apply will try next, best fit first. A skipped job waits a week. A failed one
 * comes back after a few hours (one hour when a captcha stopped it), and after three days once it
 * has failed twice in a week (`HOLD`).
 * One held for answers comes back when the user answers a question or edits Settings, and every
 * six hours in case the form changed. Dry runs don't count. Moving a job to the top ends its wait:
 * only attempts made after the move hold it, so one that fails again waits again.
 */
export async function upNext(
  userId: string,
  minVerdict: string,
  limit: number,
): Promise<{ jobKey: string; title: string; company: string; url: string; verdict: string; score: number; pinned: boolean }[]> {
  const verdicts = minVerdict === "strong" ? ["strong"] : ["strong", "good"];
  const rows = await sql<{ job_key: string; title: string; company: string; url: string; verdict: string; score: number; pinned: boolean }>(
    `select f.job_key, j.title, j.company, coalesce(nullif(j.url, ''), j.apply_url) as url, f.verdict, f.score, f.pinned_at is not null as pinned from job_fits f
     join jobs j on j.key = f.job_key and j.active and j.source = any($4::text[])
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
     order by f.pinned_at desc nulls last, f.score desc limit $3`,
    [userId, verdicts, limit, [...FORM_SOURCES]],
  );
  return rows.map((r) => ({ jobKey: r.job_key, title: r.title, company: r.company, url: r.url, verdict: r.verdict, score: r.score, pinned: r.pinned }));
}
