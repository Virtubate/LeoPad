"use client";

import Link from "next/link";
import { useMemo, useState, type ComponentProps } from "react";
import { postJson, safeUrl } from "@/lib/core/client";
import { ProofLinks } from "./ApplyActivity";
import { CompanyAvatar } from "./CompanyAvatar";
import { ArrowRight, Pencil } from "lucide-react";

export interface ApplicationRow {
  jobKey: string;
  company: string;
  title: string;
  url: string;
  status: string;
  notes: string;
  appliedAt: string | null;
  updatedAt: string;
  closed: boolean;
  emails: number;
  /** The submission LeoPad made, when it applied automatically. */
  proof: ComponentProps<typeof ProofLinks>["attempt"] | null;
}

const STATUS_OPTIONS = [
  { value: "saved", label: "Not sent" },
  { value: "applied", label: "Waiting" },
  { value: "interviewing", label: "Interview" },
  { value: "offer", label: "Offer" },
  { value: "rejected", label: "Rejected" },
];

type Stage = "saved" | "applied" | "heard" | "interviewing" | "offer";
const STAGES: { key: Stage; label: string; green?: boolean }[] = [
  { key: "saved", label: "Not sent" },
  { key: "applied", label: "Applied" },
  { key: "heard", label: "Heard back" },
  { key: "interviewing", label: "Interview", green: true },
  { key: "offer", label: "Offer", green: true },
];

const REPLIED = ["interviewing", "offer", "rejected"];
const inStage = (r: ApplicationRow, s: Stage) =>
  s === "saved" ? r.status === "saved" : s === "applied" ? r.status !== "saved" : s === "heard" ? REPLIED.includes(r.status) : r.status === s;

const date = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function ApplicationsTable({ initial }: { initial: ApplicationRow[] }) {
  const [rows, setRows] = useState(initial);
  const [stage, setStage] = useState<Stage>("applied");
  const [query, setQuery] = useState("");
  const [noteOpen, setNoteOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function update(row: ApplicationRow, patch: { status?: string; notes?: string }) {
    setError(null);
    const result = await postJson("/api/applications", { jobKey: row.jobKey, status: patch.status ?? row.status, notes: patch.notes, force: true });
    if (!result.ok) return setError(result.error);
    setRows((rs) =>
      rs.map((r) =>
        r.jobKey === row.jobKey
          ? { ...r, ...patch, appliedAt: r.appliedAt ?? (patch.status && patch.status !== "saved" ? new Date().toISOString() : null) }
          : r,
      ),
    );
  }

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => inStage(r, stage) && (!q || `${r.company} ${r.title}`.toLowerCase().includes(q)));
  }, [rows, stage, query]);

  if (rows.length === 0) {
    return (
      <div className="card p-10 text-center text-slate-500">
        No applications yet. Apply from <Link href="/dashboard" className="font-medium text-slate-900 underline">Jobs</Link>, or turn on auto-apply.
      </div>
    );
  }

  const applied = rows.filter((r) => r.status !== "saved");
  const parts = [
    { label: "Waiting", n: applied.filter((r) => r.status === "applied").length, className: "bg-slate-200" },
    { label: "Interview", n: applied.filter((r) => r.status === "interviewing").length, className: "bg-emerald-300" },
    { label: "Offer", n: applied.filter((r) => r.status === "offer").length, className: "bg-emerald-600 text-white" },
    { label: "Rejected", n: applied.filter((r) => r.status === "rejected").length, className: "bg-rose-200" },
  ].filter((p) => p.n > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap gap-8">
          {STAGES.map((s) => {
            const n = rows.filter((r) => inStage(r, s.key)).length;
            return (
              <button
                key={s.key}
                onClick={() => setStage(s.key)}
                className={`border-b-2 pb-2 text-left transition ${stage === s.key ? "border-slate-950" : "border-transparent hover:border-slate-200"}`}
              >
                <span className={`block text-3xl font-semibold ${s.green ? "text-emerald-700" : n ? "text-slate-950" : "text-slate-300"}`}>{n}</span>
                <span className="text-sm text-slate-500">{s.label}</span>
              </button>
            );
          })}
        </div>
        <input className="input max-w-56 rounded-full" placeholder="Search companies" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      {applied.length > 0 && (
        <div>
          <div className="flex h-24 gap-0.5 overflow-hidden rounded-xl">
            {parts.map((p) => (
              <div key={p.label} className={`${p.className} flex items-end p-3 text-sm font-medium`} style={{ flexGrow: p.n }}>
                {p.label} {p.n}
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-400">{applied.length} sent. Replies LeoPad finds in your inbox move them along.</p>
        </div>
      )}

      {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      <ul className="divide-y divide-slate-100 border-t border-slate-100">
        {visible.map((r) => (
          <li key={r.jobKey} className="py-3">
            <div className="flex items-center gap-4">
              <CompanyAvatar name={r.company} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-950">
                  {r.company}
                  {r.closed && <span className="chip ml-2 bg-slate-100 font-normal text-slate-500">Posting closed</span>}
                </p>
                <a href={safeUrl(r.url)} target="_blank" rel="noopener noreferrer" className="block truncate text-sm text-slate-500 hover:text-slate-900">{r.title}</a>
              </div>
              <select value={r.status} onChange={(e) => update(r, { status: e.target.value })} className="w-28 cursor-pointer bg-transparent text-sm text-slate-700 outline-none" aria-label="Status">
                {STATUS_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              <span className="hidden w-16 text-sm text-slate-500 sm:block">{r.appliedAt ? date(r.appliedAt) : "—"}</span>
              <Link
                href={`/inbox?job=${encodeURIComponent(r.jobKey)}`}
                className={`hidden w-24 items-center justify-end gap-1 text-sm sm:flex ${r.emails ? "text-slate-900 hover:underline" : "pointer-events-none text-slate-300"}`}
              >
                {r.emails} email{r.emails === 1 ? "" : "s"} <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <button className="flex w-20 items-center justify-end gap-1 text-xs text-slate-400 hover:text-slate-900" onClick={() => setNoteOpen(noteOpen === r.jobKey ? null : r.jobKey)}>
                {r.notes ? <>Note <Pencil className="h-3 w-3" /></> : "Add note"}
              </button>
            </div>
            {(r.proof || noteOpen === r.jobKey) && (
              <div className="mt-1 pl-13">
                {r.proof && <ProofLinks attempt={r.proof} />}
                {noteOpen === r.jobKey && (
                  <textarea
                    autoFocus
                    defaultValue={r.notes}
                    rows={2}
                    placeholder="Recruiter name, next step…"
                    onBlur={(e) => e.target.value !== r.notes && update(r, { notes: e.target.value })}
                    className="input mt-2 max-w-xl resize-y py-1.5"
                  />
                )}
              </div>
            )}
          </li>
        ))}
        {visible.length === 0 && <li className="py-8 text-center text-sm text-slate-400">Nothing here.</li>}
      </ul>
    </div>
  );
}
