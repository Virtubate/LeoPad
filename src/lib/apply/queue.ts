import "server-only";
import { sql } from "@/lib/core/db";
import { FORM_SOURCES } from "./form-sources";

/** The best job auto-apply should try next for a user, or null. */
export async function nextJob(userId: string, minVerdict: string): Promise<string | null> {
  return (await upNext(userId, minVerdict, 1))[0]?.jobKey ?? null;
}

/**
 * The jobs auto-apply will try next, best fit first. A job that was skipped or failed waits a few
 * days; one held for answers comes back when the user answers a question or edits Settings, and
 * every six hours in case the form changed. Dry runs don't count.
 */
export async function upNext(
  userId: string,
  minVerdict: string,
  limit: number,
): Promise<{ jobKey: string; title: string; company: string; verdict: string; score: number; pinned: boolean }[]> {
  const verdicts = minVerdict === "strong" ? ["strong"] : ["strong", "good"];
  const rows = await sql<{ job_key: string; title: string; company: string; verdict: string; score: number; pinned: boolean }>(
    `select f.job_key, j.title, j.company, f.verdict, f.score, f.pinned_at is not null as pinned from job_fits f
     join jobs j on j.key = f.job_key and j.active and j.source = any($4::text[])
     left join applications a on a.user_id = f.user_id and a.job_key = f.job_key
     left join apply_settings s on s.user_id = f.user_id
     where f.user_id = $1 and f.verdict = any($2::text[])
       and not exists (select 1 from unnest(coalesce(s.skip_companies, '{}')) c where lower(j.company) = lower(c))
       and (a.status is null or a.status = 'saved')
       and not exists (select 1 from apply_attempts t where t.user_id = f.user_id and t.job_key = f.job_key and t.mode = 'submit'
                       and ((t.status = 'skipped' and t.created_at > now() - interval '7 days')
                         or (t.status = 'failed' and t.created_at > now() - interval '3 days')
                         or (t.status = 'needs_answers' and t.created_at > greatest(
                               now() - interval '6 hours',
                               coalesce((select max(q.answered_at) from application_questions q
                                         where q.user_id = f.user_id and q.source = 'user'), 'epoch'),
                               coalesce((select p.updated_at from application_profiles p where p.user_id = f.user_id), 'epoch')))))
     order by f.pinned_at desc nulls last, f.score desc limit $3`,
    [userId, verdicts, limit, [...FORM_SOURCES]],
  );
  return rows.map((r) => ({ jobKey: r.job_key, title: r.title, company: r.company, verdict: r.verdict, score: r.score, pinned: r.pinned }));
}
