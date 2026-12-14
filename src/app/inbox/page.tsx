import Link from "next/link";
import { requireUser } from "@/lib/core/auth";
import { sql } from "@/lib/core/db";
import { getEmailAccount } from "@/lib/inbox/inbox";
import { InboxView, type InboxEmail } from "@/components/InboxView";

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const user = await requireUser();
  const { job } = await searchParams;
  const account = await getEmailAccount(user.id);
  if (!account) {
    return (
      <div className="card max-w-xl p-8">
        <h2 className="font-display text-2xl">Connect your application email</h2>
        <p className="mt-2 text-sm text-slate-600">
          LeoPad reads replies from employers there, sorts them into interviews, assessments, offers and rejections, and moves
          your applications along.
        </p>
        <Link href="/settings?s=auto-apply" className="btn-primary mt-5">Connect email</Link>
      </div>
    );
  }
  const rows = await sql<{
    id: string; from_name: string; from_address: string; subject: string; received_at: Date; category: string;
    excerpt: string; job_key: string | null; company: string | null; title: string | null;
  }>(
    `select e.id, e.from_name, e.from_address, e.subject, e.received_at, e.category, e.excerpt, e.job_key, j.company, j.title
     from inbound_emails e left join jobs j on j.key = e.job_key
     where e.user_id = $1 and e.category <> 'other' order by e.received_at desc limit 300`,
    [user.id],
  );
  const emails: InboxEmail[] = rows.map((r) => ({
    id: r.id,
    from: r.from_name || r.from_address,
    fromAddress: r.from_address,
    subject: r.subject,
    receivedAt: new Date(r.received_at).toISOString(),
    category: r.category,
    excerpt: r.excerpt,
    jobKey: r.job_key,
    company: r.company,
    title: r.title,
  }));
  return <InboxView emails={emails} account={account.address} initialJob={job ?? null} />;
}
