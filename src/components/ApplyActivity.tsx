import type { AttemptView } from "@/lib/autoapply/store";
import type { InboundView } from "@/lib/inbox";
import { safeUrl } from "@/lib/client";

const ATTEMPT: Record<string, { label: string; className: string }> = {
  submitted: { label: "Submitted", className: "bg-emerald-50 text-emerald-700" },
  dry_run: { label: "Test fill, not submitted", className: "bg-slate-100 text-slate-700" },
  needs_answers: { label: "Needs your answers", className: "bg-amber-50 text-amber-800" },
  skipped: { label: "Skipped", className: "bg-slate-100 text-slate-600" },
  failed: { label: "Failed", className: "bg-rose-50 text-rose-700" },
};

const EMAIL: Record<string, { label: string; className: string }> = {
  confirmation: { label: "Confirmation", className: "bg-slate-100 text-slate-700" },
  verification_code: { label: "Security code", className: "bg-slate-100 text-slate-700" },
  interview: { label: "Interview", className: "bg-emerald-50 text-emerald-700" },
  assessment: { label: "Assessment", className: "bg-indigo-50 text-indigo-700" },
  offer: { label: "Offer", className: "bg-emerald-100 text-emerald-800" },
  rejection: { label: "Rejection", className: "bg-rose-50 text-rose-700" },
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function ProofLinks({ attempt: a }: { attempt: Pick<AttemptView, "id" | "hasResume" | "hasCoverLetter" | "hasFormScreenshot" | "hasScreenshot" | "status"> }) {
  const links = [
    a.hasResume && { kind: "resume", label: "Resume sent" },
    a.hasCoverLetter && { kind: "cover-letter", label: "Cover letter sent" },
    a.hasFormScreenshot && { kind: "form", label: "Filled form" },
    a.hasScreenshot && {
      kind: "confirmation",
      label: a.status === "submitted" ? "Confirmation page" : a.status === "dry_run" ? "Filled form (not submitted)" : "Final screen",
    },
  ].filter((l): l is { kind: string; label: string } => Boolean(l));
  if (!links.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-3 text-xs font-medium">
      {links.map((l) => (
        <a key={l.kind} href={`/api/apply/proof/${a.id}/${l.kind}`} target="_blank" rel="noopener noreferrer" className="text-indigo-700 hover:underline">
          {l.label} ↗
        </a>
      ))}
    </div>
  );
}

export function ApplyActivity({ attempts }: { attempts: AttemptView[] }) {
  if (!attempts.length) return null;
  return (
    <section className="card p-6">
      <h2 className="font-semibold">Auto-apply activity</h2>
      <p className="mt-1 text-sm text-slate-600">Every application LeoPad tried, with what it entered and a screenshot of the form.</p>
      <ul className="mt-4 divide-y divide-slate-100">
        {attempts.map((a) => (
          <li key={a.id} className="py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${ATTEMPT[a.status]?.className ?? ""}`}>
                {ATTEMPT[a.status]?.label ?? a.status}
              </span>
              <a href={safeUrl(a.url)} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">
                {a.title}
              </a>
              <span className="text-sm text-slate-600">{a.company}</span>
              <span className="ml-auto text-xs text-slate-500">{when(a.createdAt)}</span>
            </div>
            <p className="mt-1 text-sm text-slate-700">{a.reason}</p>
            <ProofLinks attempt={a} />
            {(a.answers.length > 0 || a.hasScreenshot) && (
              <details className="mt-1 text-sm">
                <summary className="cursor-pointer text-xs font-medium text-indigo-700">What LeoPad entered</summary>
                {a.answers.length > 0 && (
                  <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    {a.answers.map((x, i) => (
                      <div key={i} className="contents">
                        <dt className="text-slate-500">{x.label}</dt>
                        <dd className="text-slate-800">{x.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {a.hasScreenshot && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/apply/screenshot/${a.id}`}
                    alt={`The application form for ${a.title}`}
                    loading="lazy"
                    className="mt-3 max-h-[32rem] w-full rounded-lg border border-slate-200 object-contain object-top"
                  />
                )}
              </details>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function InboxActivity({ emails, connected }: { emails: InboundView[]; connected: boolean }) {
  if (!connected) return null;
  return (
    <section className="card p-6">
      <h2 className="font-semibold">Replies from companies</h2>
      <p className="mt-1 text-sm text-slate-600">
        From your application email. Interviews, assessments, offers and rejections update the status above.
      </p>
      {emails.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">Nothing yet.</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100">
          {emails.map((e) => (
            <li key={e.id} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${EMAIL[e.category]?.className ?? ""}`}>
                  {EMAIL[e.category]?.label ?? e.category}
                </span>
                <span className="font-medium">{e.subject || "(no subject)"}</span>
                <span className="ml-auto text-xs text-slate-500">{when(e.receivedAt)}</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">{e.fromName || e.fromAddress}</p>
              {e.category !== "verification_code" && <p className="mt-1 line-clamp-2 text-sm text-slate-700">{e.excerpt}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
