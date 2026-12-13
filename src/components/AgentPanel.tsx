import Link from "next/link";
import type { AgentStatus } from "@/lib/agent-status";
import { CompanyAvatar } from "./CompanyAvatar";

function Heading({ children, href }: { children: React.ReactNode; href?: string }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h3 className="eyebrow">{children}</h3>
      {href && <Link href={href} className="text-slate-400 hover:text-slate-900" aria-label="Open">→</Link>}
    </div>
  );
}

export function AgentPanel({ status }: { status: AgentStatus }) {
  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-7 overflow-y-auto border-l border-slate-200 bg-slate-50/70 p-5 xl:flex print:hidden">
      <div>
        <p className="font-semibold">LeoPad agent</p>
        {status.enabled ? (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Applying on my own · {status.sentToday} of {status.dailyLimit} today
          </p>
        ) : (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500">
            <span className="h-2 w-2 rounded-full bg-slate-300" />
            Not applying on my own ·{" "}
            <Link href="/application-profile#auto-apply" className="font-medium text-slate-900 underline-offset-2 hover:underline">Turn on</Link>
          </p>
        )}
        {status.enabled && <p className="mt-1 text-xs text-slate-400">Checks for the next application every 15 minutes.</p>}
      </div>

      {status.questionsWaiting > 0 && (
        <Link href="/application-profile" className="block rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 hover:border-amber-300">
          <span className="font-semibold">{status.questionsWaiting} question{status.questionsWaiting === 1 ? "" : "s"} need you.</span>{" "}
          Applications that ask them wait until you answer.
        </Link>
      )}

      <section>
        <Heading href="/applications">Applied</Heading>
        {status.recent.length ? (
          <div className="flex flex-wrap gap-1.5">
            {status.recent.map((r, i) => <CompanyAvatar key={i} name={r.company} />)}
          </div>
        ) : (
          <p className="text-sm text-slate-400">Nothing yet.</p>
        )}
      </section>

      <section>
        <Heading>Up next</Heading>
        {status.upNext.length ? (
          <ul className="space-y-3">
            {status.upNext.map((j) => (
              <li key={j.jobKey} className="flex items-center gap-3">
                <CompanyAvatar name={j.company} size="h-8 w-8" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">{j.title}</p>
                  <p className="truncate text-xs text-slate-500">
                    {j.company} · {j.verdict === "strong" ? "Strong fit" : "Good fit"}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-400">No reviewed fits waiting. New ones appear as the AI reads your matches.</p>
        )}
      </section>
    </aside>
  );
}
