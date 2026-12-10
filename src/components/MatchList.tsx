"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { postJson, safeUrl } from "@/lib/client";
import type { MatchView } from "@/lib/matches";

type View = "review" | "saved" | "all";
const PAGE = 40;

const SPONSORSHIP: Record<string, { label: string; className: string }> = {
  yes: { label: "Sponsorship offered", className: "bg-emerald-50 text-emerald-700" },
  likely: { label: "Sponsors H-1B", className: "bg-emerald-50 text-emerald-700" },
  no: { label: "No sponsorship", className: "bg-rose-50 text-rose-700" },
  unknown: { label: "Sponsorship not stated", className: "bg-slate-100 text-slate-600" },
};

const VERDICT: Record<string, { label: string; className: string }> = {
  strong: { label: "Strong fit", className: "bg-emerald-50 text-emerald-700" },
  good: { label: "Good fit", className: "bg-indigo-50 text-indigo-700" },
  stretch: { label: "Stretch", className: "bg-amber-50 text-amber-800" },
  weak: { label: "Weak fit", className: "bg-rose-50 text-rose-700" },
};

const MET: Record<string, { label: string; className: string }> = {
  yes: { label: "Meets", className: "bg-emerald-50 text-emerald-700" },
  partial: { label: "Partly", className: "bg-amber-50 text-amber-800" },
  no: { label: "Missing", className: "bg-rose-50 text-rose-700" },
};

function FitDetails({ fit }: { fit: NonNullable<MatchView["fit"]> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <p className="text-sm text-slate-700">{fit.summary}</p>
      <button className="mt-1 text-xs font-medium text-indigo-700 hover:text-indigo-900" onClick={() => setOpen((o) => !o)}>
        {open ? "Hide requirements" : `How you compare on ${fit.requirements.length} requirements`}
      </button>
      {open && (
        <ul className="mt-2 space-y-1.5">
          {fit.requirements.map((r, i) => (
            <li key={i} className="flex gap-2 text-xs">
              <span className={`h-fit shrink-0 rounded px-1.5 py-0.5 font-medium ${MET[r.met].className}`}>{MET[r.met].label}</span>
              <span>
                <span className="font-medium text-slate-800">{r.text}</span>
                {r.importance === "nice" && <span className="text-slate-400"> (preferred)</span>}
                {r.evidence && <span className="block text-slate-500">{r.evidence}</span>}
              </span>
            </li>
          ))}
          {fit.gaps.length > 0 && (
            <li className="pt-1 text-xs text-slate-600">
              <span className="font-medium">To strengthen your case:</span> {fit.gaps.join(" ")}
            </li>
          )}
          {fit.sample && <li className="text-xs text-amber-700">Sample review: no AI model is connected in this environment.</li>}
        </ul>
      )}
    </div>
  );
}

function scoreColor(score: number): string {
  if (score >= 80) return "bg-emerald-600";
  if (score >= 65) return "bg-indigo-600";
  return "bg-slate-500";
}

export function MatchList({ matches, needsSponsorship }: { matches: MatchView[]; needsSponsorship: boolean }) {
  const [statuses, setStatuses] = useState<Record<string, string | null>>(() =>
    Object.fromEntries(matches.map((m) => [m.key, m.status])),
  );
  const [view, setView] = useState<View>("review");
  const [query, setQuery] = useState("");
  const [newOnly, setNewOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [message, setMessage] = useState<string | null>(null);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return matches.filter((m) => {
      const status = statuses[m.key];
      if (view === "review" && (status || m.appliedToRepost)) return false;
      if (view === "saved" && status !== "saved") return false;
      if (newOnly && !m.isNew) return false;
      if (q && !`${m.title} ${m.company} ${m.locations.join(" ")}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [matches, statuses, view, query, newOnly]);

  async function setStatus(m: MatchView, status: string, force = false) {
    setMessage(null);
    const result = await postJson("/api/applications", { jobKey: m.key, status, force });
    if (result.ok) {
      setStatuses((s) => ({ ...s, [m.key]: status === "remove" ? null : status }));
      if (status === "applied") setMessage(`Marked ${m.title} at ${m.company} as applied. It's in your Applications.`);
      return;
    }
    if (result.status === 409 && result.data?.duplicate) {
      if (window.confirm(`${result.error}\n\nMark this one as applied anyway?`)) await setStatus(m, status, true);
      return;
    }
    setMessage(result.error);
  }

  const [applying, setApplying] = useState<string | null>(null);

  async function autoApply(m: MatchView) {
    if (!window.confirm(`LeoPad will fill and submit the application for ${m.title} at ${m.company} using your saved answers. Continue?`)) return;
    setApplying(m.key);
    setMessage(`Applying to ${m.title} at ${m.company}. This takes a minute or two…`);
    const result = await postJson<{ status: string; reason: string }>("/api/apply/job", { jobKey: m.key, mode: "submit" });
    setApplying(null);
    if (!result.ok) return setMessage(result.error);
    if (result.data.status === "submitted") {
      setStatuses((s) => ({ ...s, [m.key]: "applied" }));
      setMessage(`Applied to ${m.title} at ${m.company}. The screenshot is in your Applications.`);
    } else {
      setMessage(`Didn't apply to ${m.title} at ${m.company}: ${result.data.reason}`);
    }
  }

  const counts = {
    review: matches.filter((m) => !statuses[m.key] && !m.appliedToRepost).length,
    saved: matches.filter((m) => statuses[m.key] === "saved").length,
    all: matches.length,
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg bg-slate-200/70 p-1 text-sm font-medium">
          {(["review", "saved", "all"] as const).map((v) => (
            <button
              key={v}
              onClick={() => {
                setView(v);
                setLimit(PAGE);
              }}
              className={`rounded-md px-3 py-1.5 transition ${view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}
            >
              {v === "review" ? "To review" : v === "saved" ? "Saved" : "All"}{" "}
              <span className="text-slate-400">{counts[v]}</span>
            </button>
          ))}
        </div>
        <input
          className="input max-w-xs"
          placeholder="Search title, company or city"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(PAGE);
          }}
        />
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" className="h-4 w-4" checked={newOnly} onChange={(e) => setNewOnly(e.target.checked)} />
          New in the last 3 days
        </label>
      </div>

      {message && <p className="rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-800">{message}</p>}

      {visible.length === 0 && (
        <div className="card p-10 text-center text-slate-600">
          {view === "saved" ? "Nothing saved yet." : "No roles match these filters."}
        </div>
      )}

      <ul className="space-y-3">
        {visible.slice(0, limit).map((m) => {
          const status = statuses[m.key];
          const sponsorship = SPONSORSHIP[m.sponsorship] ?? SPONSORSHIP.unknown;
          const shown = m.fit ? m.fit.score : m.score;
          return (
            <li key={m.key} className="card flex gap-4 p-4 sm:p-5">
              <div className="flex shrink-0 flex-col items-center gap-1">
                <div
                  className={`grid h-12 w-12 place-items-center rounded-xl text-lg font-semibold text-white ${scoreColor(shown)}`}
                  title={m.fit ? "How well your experience meets this job's requirements, out of 100" : "Keyword match out of 100. The full review is pending."}
                >
                  {Math.round(shown)}
                </div>
                <span className="text-[10px] uppercase tracking-wide text-slate-400">{m.fit ? "Fit" : "Keywords"}</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={safeUrl(m.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-slate-900 hover:text-indigo-700"
                  >
                    {m.title}
                  </a>
                  {m.isNew && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">New</span>}
                  {status && (
                    <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-xs font-medium capitalize text-indigo-800">{status}</span>
                  )}
                </div>
                <p className="mt-0.5 text-sm text-slate-600">
                  <span className="font-medium text-slate-800">{m.company}</span>
                  {" · "}
                  {m.locations.slice(0, 2).join(" · ") || "Location not listed"}
                  {m.locations.length > 2 && ` · +${m.locations.length - 2} more`}
                  {m.compensation && ` · ${m.compensation}`}
                </p>
                {m.appliedToRepost && (
                  <p className="mt-2 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800">
                    You applied to this role on {new Date(m.appliedToRepost).toLocaleDateString("en-US")}. This looks like a repost.
                  </p>
                )}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {m.fit && (
                    <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${VERDICT[m.fit.verdict].className}`}>
                      {VERDICT[m.fit.verdict].label}
                    </span>
                  )}
                  {(needsSponsorship || m.sponsorship !== "unknown") && (
                    <span className={`rounded px-1.5 py-0.5 text-xs ${sponsorship.className}`}>{sponsorship.label}</span>
                  )}
                  {m.matchedSkills.slice(0, 8).map((s) => (
                    <span key={s} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">{s}</span>
                  ))}
                  {m.notes
                    .filter((n) => n !== "preferred location" && !n.endsWith("postings"))
                    .map((n) => (
                      <span key={n} className="rounded bg-orange-50 px-1.5 py-0.5 text-xs text-orange-700">{n}</span>
                    ))}
                </div>
                {m.fit && <FitDetails fit={m.fit} />}
              </div>
              <div className="flex shrink-0 flex-col gap-2 sm:w-36">
                <a href={safeUrl(m.applyUrl || m.url)} target="_blank" rel="noopener noreferrer" className="btn-primary">
                  Apply ↗
                </a>
                {status === "applied" ? (
                  <button className="btn-secondary" onClick={() => setStatus(m, "remove")}>Undo applied</button>
                ) : (
                  <button className="btn-secondary" onClick={() => setStatus(m, "applied")}>Mark applied</button>
                )}
                {m.key.startsWith("greenhouse:") && status !== "applied" && (
                  <button className="btn-secondary" disabled={applying !== null} onClick={() => autoApply(m)}>
                    {applying === m.key ? "Applying…" : "Auto-apply"}
                  </button>
                )}
                <Link href={`/tailor/${encodeURIComponent(m.key)}`} className="btn-secondary">
                  Tailor resume
                </Link>
                <div className="flex gap-2">
                  <button
                    className="btn-ghost flex-1 px-2"
                    onClick={() => setStatus(m, status === "saved" ? "remove" : "saved")}
                  >
                    {status === "saved" ? "Unsave" : "Save"}
                  </button>
                  <button
                    className="btn-ghost flex-1 px-2"
                    onClick={() => setStatus(m, status === "skipped" ? "remove" : "skipped")}
                  >
                    {status === "skipped" ? "Unskip" : "Skip"}
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {visible.length > limit && (
        <div className="text-center">
          <button className="btn-secondary" onClick={() => setLimit((l) => l + PAGE)}>
            Show more ({visible.length - limit} left)
          </button>
        </div>
      )}
    </div>
  );
}
