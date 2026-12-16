"use client";

import type { AttemptView } from "@/lib/apply/attempts";
import { safeUrl } from "@/lib/core/client";
import { ChevronRight, ExternalLink } from "lucide-react";
import { useState } from "react";
import { CompanyAvatar } from "./CompanyAvatar";
import { ResumeChanges } from "./ResumeChanges";

const ATTEMPT: Record<string, { label: string; className: string }> = {
  submitted: { label: "Submitted", className: "bg-emerald-50 text-emerald-700" },
  dry_run: { label: "Test fill", className: "bg-slate-100 text-slate-700" },
  needs_answers: { label: "Needs your answers", className: "bg-amber-50 text-amber-800" },
  skipped: { label: "Skipped", className: "bg-slate-100 text-slate-600" },
  failed: { label: "Didn't go through", className: "bg-rose-50 text-rose-700" },
};

export function ProofLinks({ attempt: a }: { attempt: Pick<AttemptView, "id" | "hasResume" | "hasCoverLetter" | "hasFormScreenshot" | "hasScreenshot" | "status" | "tailoring"> }) {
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
    <div className="mt-1 flex flex-wrap items-start gap-3 text-xs font-medium">
      {links.map((l) => (
        <a key={l.kind} href={`/api/apply/proof/${a.id}/${l.kind}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-slate-900 hover:underline">
          {l.label} <ExternalLink className="h-3 w-3" />
        </a>
      ))}
      {a.hasResume && <ResumeChanges tailoring={a.tailoring} />}
    </div>
  );
}

const TABS = [
  { key: "all", label: "All" },
  { key: "submitted", label: "Submitted", green: true },
  { key: "needs_answers", label: "Needs you" },
  { key: "failed", label: "Didn't go through" },
  { key: "skipped", label: "Skipped" },
  { key: "dry_run", label: "Test fills" },
] as const;

type Tab = (typeof TABS)[number]["key"];

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** Everything the agent tried, newest first, grouped by day, filterable by outcome. */
export function ApplyActivity({ attempts }: { attempts: AttemptView[] }) {
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const visible = attempts.filter(
    (a) => (tab === "all" || a.status === tab) && words.every((w) => `${a.company} ${a.title}`.toLowerCase().includes(w)),
  );
  const days: { label: string; items: AttemptView[] }[] = [];
  for (const a of visible) {
    const label = dayLabel(a.createdAt);
    const last = days[days.length - 1];
    if (last?.label === label) last.items.push(a);
    else days.push({ label, items: [a] });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap gap-8">
          {TABS.map((t) => {
            const n = t.key === "all" ? attempts.length : attempts.filter((a) => a.status === t.key).length;
            if (n === 0 && t.key !== "all" && t.key !== "submitted") return null;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`border-b-2 pb-2 text-left transition ${tab === t.key ? "border-slate-950" : "border-transparent hover:border-slate-200"}`}
              >
                <span className={`block text-3xl font-semibold ${"green" in t && n ? "text-emerald-700" : n ? "text-slate-950" : "text-slate-300"}`}>{n}</span>
                <span className="text-sm text-slate-500">{t.label}</span>
              </button>
            );
          })}
        </div>
        <input className="input max-w-56 rounded-full" placeholder="Search companies" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <p className="text-xs text-slate-400">Every application LeoPad tried, with what it entered, the documents it sent and a screenshot of the form.</p>

      {days.map((day) => (
        <section key={day.label}>
          <h3 className="eyebrow mb-1">{day.label}</h3>
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {day.items.map((a) => <AttemptRow key={a.id} a={a} />)}
          </ul>
        </section>
      ))}
      {visible.length === 0 && <p className="border-t border-slate-100 py-8 text-center text-sm text-slate-400">Nothing here.</p>}
    </div>
  );
}

function AttemptRow({ a }: { a: AttemptView }) {
  const [open, setOpen] = useState(false);
  const status = ATTEMPT[a.status];
  const details = a.answers.length > 0 || a.hasScreenshot;
  return (
    <li className="py-3">
      <div className="flex items-center gap-4">
        <CompanyAvatar name={a.company} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-950">{a.company || "Unknown company"}</p>
          <a href={safeUrl(a.url)} target="_blank" rel="noopener noreferrer" title="View the job posting" className="group flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900">
            <span className="truncate">{a.title}</span>
            {a.url && <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-slate-700 group-hover:underline">View posting <ExternalLink className="h-3 w-3" /></span>}
          </a>
        </div>
        <span className={`chip shrink-0 ${status?.className ?? "bg-slate-100 text-slate-600"}`}>{status?.label ?? a.status}</span>
        <span className="hidden w-20 shrink-0 text-right text-sm text-slate-500 sm:block">{time(a.createdAt)}</span>
      </div>
      <div className="mt-1 pl-13">
        <p className="text-sm text-slate-600">{a.reason}</p>
        <ProofLinks attempt={a} />
        {details && (
          <button type="button" onClick={() => setOpen((o) => !o)} className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-slate-900 hover:underline">
            <ChevronRight className={`h-3 w-3 transition ${open ? "rotate-90" : ""}`} />
            What LeoPad entered
          </button>
        )}
        {open && (
          <div className="mt-2 rounded-xl border border-slate-200 bg-white p-4">
            {a.answers.length > 0 && (
              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                {a.answers.map((x, i) => (
                  <div key={i}>
                    <dt className="text-xs text-slate-500">{x.label}</dt>
                    <dd className="text-slate-900">{x.value}</dd>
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
                className={`${a.answers.length ? "mt-4" : ""} max-h-[32rem] w-full rounded-lg border border-slate-200 object-contain object-top`}
              />
            )}
          </div>
        )}
      </div>
    </li>
  );
}
