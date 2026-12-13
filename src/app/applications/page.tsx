import { requireUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { ApplicationsTable, type ApplicationRow } from "@/components/ApplicationsTable";

export default async function ApplicationsPage() {
  const user = await requireUser();
  const rows = await sql<{
    job_key: string; company: string; title: string; url: string; status: string; notes: string;
    applied_at: Date | null; updated_at: Date; active: boolean | null; job_url: string | null; emails: number;
    proof_id: string | null; has_screenshot: boolean | null; has_form: boolean | null; has_resume: boolean | null; has_cover: boolean | null;
  }>(
    `select a.job_key, a.company, a.title, a.url, a.status, a.notes, a.applied_at, a.updated_at,
            j.active, j.url as job_url, t.id as proof_id, t.screenshot is not null as has_screenshot,
            t.form_screenshot is not null as has_form, coalesce(length(t.resume_pdf), 0) > 0 as has_resume,
            coalesce(length(t.cover_letter_pdf), 0) > 0 as has_cover,
            (select count(*)::int from inbound_emails e where e.user_id = a.user_id and e.job_key = a.job_key) as emails
     from applications a left join jobs j on j.key = a.job_key
     left join lateral (
       select id, screenshot, form_screenshot, resume_pdf, cover_letter_pdf from apply_attempts
       where user_id = a.user_id and job_key = a.job_key and status = 'submitted'
       order by created_at desc limit 1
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
          hasResume: Boolean(r.has_resume), hasCoverLetter: Boolean(r.has_cover),
        }
      : null,
  }));
  return <ApplicationsTable initial={applications} />;
}
