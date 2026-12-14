import { requireUser } from "@/lib/core/auth";
import { sql } from "@/lib/core/db";
import { BoardList } from "@/components/BoardList";

const SOURCES = [
  { id: "greenhouse", name: "Greenhouse", note: "LeoPad finds these jobs and applies to them for you." },
  { id: "lever", name: "Lever", note: "LeoPad finds these jobs. Lever shows its browser a picture captcha on every application, so your Backlog lists the good fits for you to send." },
  { id: "ashby", name: "Ashby", note: "LeoPad finds these jobs and applies to them for you." },
];

const COMING = [
  { name: "Workday", note: "Used by many large employers. Applying needs an account per company, so it comes next." },
  { name: "SmartRecruiters", note: "Public job feed; planned next for finding jobs." },
  { name: "Workable", note: "Public job feed; planned next for finding jobs." },
];

export default async function BoardsPage() {
  await requireUser();
  const boards = await sql<{ source: string; name: string; job_count: number; last_fetched_at: Date | null; last_error: string | null }>(
    "select source, name, job_count, last_fetched_at, last_error from boards order by job_count desc, name",
  );
  const totals = new Map<string, { companies: number; jobs: number }>();
  for (const b of boards) {
    const t = totals.get(b.source) ?? { companies: 0, jobs: 0 };
    totals.set(b.source, { companies: t.companies + 1, jobs: t.jobs + b.job_count });
  }

  return (
    <div className="max-w-6xl space-y-8">
      <div>
        <h1 className="font-display text-3xl">Job boards</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          LeoPad reads company career pages directly through their public job feeds, every hour. It never logs in to job
          sites or scrapes LinkedIn or Indeed, whose terms forbid automated access.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {SOURCES.map((s) => {
          const t = totals.get(s.id) ?? { companies: 0, jobs: 0 };
          return (
            <div key={s.id} className="card p-5">
              <div className="flex items-center justify-between">
                <p className="font-semibold">{s.name}</p>
                <span className="chip bg-emerald-50 text-emerald-700">Live</span>
              </div>
              <p className="mt-3 font-display text-3xl">{t.jobs.toLocaleString("en-US")}</p>
              <p className="text-sm text-slate-500">open jobs at {t.companies} companies</p>
              <p className="mt-3 text-xs text-slate-500">{s.note}</p>
            </div>
          );
        })}
      </div>

      <div>
        <h2 className="eyebrow mb-3">Coming soon</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {COMING.map((c) => (
            <div key={c.name} className="card border-dashed p-5">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-slate-700">{c.name}</p>
                <span className="chip bg-slate-100 text-slate-500">Soon</span>
              </div>
              <p className="mt-2 text-xs text-slate-500">{c.note}</p>
            </div>
          ))}
        </div>
      </div>

      <BoardList
        boards={boards.map((b) => ({
          source: b.source,
          name: b.name,
          jobs: b.job_count,
          checked: b.last_fetched_at ? new Date(b.last_fetched_at).toISOString() : null,
          failing: Boolean(b.last_error),
        }))}
      />
    </div>
  );
}
