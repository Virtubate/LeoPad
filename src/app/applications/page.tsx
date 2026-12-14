import { requireUser } from "@/lib/core/auth";
import type { Tailoring } from "@/lib/apply/attempts";
import { sql } from "@/lib/core/db";
import { ApplicationsTable, type ApplicationRow } from "@/components/ApplicationsTable";

export default async function ApplicationsPage() {
  const user = await requireUser();
  const rows = await sql<{
    job_key: string; company: string; title: string; url: string; status: string; notes: string;
    applied_at: Date | null; updated_at: Date; active: boolean | null; job_url: string | null; emails: number;
    proof_id: string | null; has_screenshot: boolean | null; has_form: boolean | null; has_resume: boolean | null; has_cover: boolean | null;
    tailoring: Tailoring | null;
  }>(
    `select a.job_key, a.company, a.title, a.url, a.status, a.notes, a.applied_at, a.updated_at,
            j.active, j.url as job_url, t.id as proof_id, t.screenshot is not null as has_screenshot,
            t.form_screenshot is not null as has_form, coalesce(length(t.resume_pdf), 0) > 0 as has_resume,
            coalesce(length(t.cover_letter_pdf), 0) > 0 as has_cover, t.tailoring,
            (select count(*)::int from inbound_emails e where e.user_id = a.user_id and e.job_key = a.job_key) as emails
     from applications a left join jobs j on j.key = a.job_key
     left join lateral (
       select x.id, x.screenshot, x.form_screenshot, x.resume_pdf, x.cover_letter_pdf,
              case when d.id is not null then jsonb_build_object('changes', coalesce(d.content->'changes', '[]'), 'edits', coalesce(d.content->'edits', '[]'),
                'keywords', coalesce(d.content->'keywords', '[]'), 'missing', coalesce(d.content->'missing', '[]')) end as tailoring
       from apply_attempts x left join tailored_documents d on d.id = x.tailored_document_id
       where x.user_id = a.user_id and x.job_key = a.job_key and x.status = 'submitted'
       order by x.created_at desc limit 1
     ) t on true
     where a.user_id = $1 and a.status <> 'skipped'
     order by coalesce(a.applied_at, a.updated_at) desc`,
    [user.id],
  );
  const applications: ApplicationRow[] = rows.map((r) => ({
    jobKey: r.job_key,
    company: r.company,
    title: r.title,
    url: r.job_url || r.url,
    status: r.status,
    notes: r.notes,
    appliedAt: r.applied_at ? new Date(r.applied_at).toISOString() : null,
    updatedAt: new Date(r.updated_at).toISOString(),
    closed: r.active === false,
    emails: r.emails,
    proof: r.proof_id
      ? {
          id: r.proof_id, status: "submitted", hasScreenshot: Boolean(r.has_screenshot), hasFormScreenshot: Boolean(r.has_form),
          hasResume: Boolean(r.has_resume), hasCoverLetter: Boolean(r.has_cover), tailoring: r.tailoring,
        }
      : null,
  }));
  return <ApplicationsTable initial={applications} />;
}
