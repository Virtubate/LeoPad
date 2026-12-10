import { requireUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { ApplicationsTable, type ApplicationRow } from "@/components/ApplicationsTable";
import { ApplyActivity, InboxActivity } from "@/components/ApplyActivity";
import { listAttempts } from "@/lib/autoapply/store";
import { getEmailAccount, recentEmails } from "@/lib/inbox";

export default async function ApplicationsPage() {
  const user = await requireUser();
  const rows = await sql<{
    job_key: string; company: string; title: string; url: string; status: string; notes: string;
    applied_at: Date | null; updated_at: Date; active: boolean | null; job_url: string | null;
  }>(
    `select a.job_key, a.company, a.title, a.url, a.status, a.notes, a.applied_at, a.updated_at,
            j.active, j.url as job_url
     from applications a left join jobs j on j.key = a.job_key
     where a.user_id = $1 and a.status <> 'skipped'
     order by coalesce(a.applied_at, a.updated_at) desc`,
    [user.id],
  );
  const [attempts, account, emails] = await Promise.all([listAttempts(user.id), getEmailAccount(user.id), recentEmails(user.id)]);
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
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Applications</h1>
        <p className="mt-1 text-slate-600">
          Everything you&apos;ve saved or applied to. LeoPad uses this list to keep you from applying to the same role twice.
        </p>
      </div>
      <ApplicationsTable initial={applications} />
      <InboxActivity emails={emails} connected={account !== null} />
      <ApplyActivity attempts={attempts} />
    </div>
  );
}
