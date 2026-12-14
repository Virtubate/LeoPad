"use client";

import { useMemo, useState } from "react";
import { timeAgo } from "@/lib/core/client";
import { CompanyAvatar } from "./CompanyAvatar";
import { ExternalLink, X } from "lucide-react";

export interface InboxEmail {
  id: string;
  from: string;
  fromAddress: string;
  subject: string;
  receivedAt: string;
  category: string;
  excerpt: string;
  jobKey: string | null;
  company: string | null;
  title: string | null;
}

const FILTERS: { key: string; label: string; categories?: string[] }[] = [
  { key: "all", label: "All" },
  { key: "interview", label: "Interview", categories: ["interview"] },
  { key: "assessment", label: "Assessment", categories: ["assessment"] },
  { key: "offer", label: "Offer", categories: ["offer"] },
  { key: "rejection", label: "Rejection", categories: ["rejection"] },
  { key: "applied", label: "Applied", categories: ["confirmation"] },
  { key: "verification", label: "Verification", categories: ["verification_code"] },
];

const TAG: Record<string, string> = {
  interview: "Interview",
  assessment: "Assessment",
  offer: "Offer",
  rejection: "Rejection",
  confirmation: "Applied",
  verification_code: "Verification",
};

export function InboxView({ emails, account, initialJob }: { emails: InboxEmail[]; account: string; initialJob: string | null }) {
  const [filter, setFilter] = useState("all");
  const [job, setJob] = useState(initialJob);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const visible = useMemo(() => {
    const cats = FILTERS.find((f) => f.key === filter)?.categories;
    const q = query.trim().toLowerCase();
    return emails.filter(
      (e) =>
        (!cats || cats.includes(e.category)) &&
        (!job || e.jobKey === job) &&
        (!q || `${e.from} ${e.subject} ${e.company ?? ""} ${e.excerpt}`.toLowerCase().includes(q)),
    );
  }, [emails, filter, job, query]);
  const open = visible.find((e) => e.id === selected) ?? null;
  const gmail = /@(gmail|googlemail)\.com$/i.test(account);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-5 text-sm">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`border-b-2 pb-1 transition ${filter === f.key ? "border-slate-950 text-slate-950" : "border-transparent text-slate-500 hover:text-slate-900"}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {job && (
            <button className="pill" onClick={() => setJob(null)}>
              {emails.find((e) => e.jobKey === job)?.company ?? "One application"} <X className="h-3.5 w-3.5" />
            </button>
          )}
          <input className="input w-56 rounded-full py-2" placeholder="Search mail" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </div>

      <div className="grid min-h-[70vh] grid-cols-1 overflow-hidden rounded-2xl border border-slate-200 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <ul className="divide-y divide-slate-100 overflow-y-auto border-slate-200 md:max-h-[75vh] md:border-r">
          {visible.map((e) => (
            <li key={e.id}>
              <button
                onClick={() => setSelected(e.id)}
                className={`flex w-full gap-3 px-4 py-3 text-left transition ${open?.id === e.id ? "bg-slate-100" : "hover:bg-slate-50"}`}
              >
                <CompanyAvatar name={e.company ?? e.from} size="h-8 w-8" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-slate-950">{e.company ?? e.from}</p>
                    <span className="shrink-0 text-xs text-slate-400">{timeAgo(e.receivedAt)}</span>
                  </div>
                  <p className="truncate text-sm text-slate-600">{e.subject || "(no subject)"}</p>
                  <span className="chip mt-1 bg-slate-100 text-slate-600">{TAG[e.category] ?? e.category}</span>
                </div>
              </button>
            </li>
          ))}
          {visible.length === 0 && <li className="p-8 text-center text-sm text-slate-400">No emails here.</li>}
        </ul>
        <div className="hidden p-8 md:block">
          {open ? (
            <article>
              <span className="chip bg-slate-100 text-slate-600">{TAG[open.category] ?? open.category}</span>
              <h2 className="mt-3 text-xl font-semibold tracking-tight">{open.subject || "(no subject)"}</h2>
              <p className="mt-1 text-sm text-slate-500">
                {open.from} &lt;{open.fromAddress}&gt; · {new Date(open.receivedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
              </p>
              {open.company && (
                <p className="mt-3 text-sm text-slate-600">
                  About your application to <span className="font-medium text-slate-900">{open.title}</span> at {open.company}
                </p>
              )}
              <p className="mt-6 whitespace-pre-line text-sm leading-relaxed text-slate-800">{open.excerpt}</p>
              {gmail && (
                <a
                  className="btn-secondary mt-6"
                  target="_blank"
                  rel="noopener noreferrer"
                  href={`https://mail.google.com/mail/u/${encodeURIComponent(account)}/#search/${encodeURIComponent(`from:${open.fromAddress} subject:"${open.subject}"`)}`}
                >
                  Open full email in Gmail <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </article>
          ) : (
            <p className="text-sm text-slate-400">Pick an email to read.</p>
          )}
        </div>
      </div>
    </div>
  );
}
