"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { TOP_COUNT } from "@/lib/apply-top";
import { postJson, safeUrl } from "@/lib/client";
import type { MatchView } from "@/lib/matches";
import { CompanyAvatar } from "./CompanyAvatar";

type View = "review" | "saved" | "all";
type FitFilter = "any" | "good" | "strong";
type Sort = "fit" | "newest";
const PAGE = 24;

const SPONSORSHIP: Record<string, { label: string; className: string }> = {
  yes: { label: "Sponsors visas", className: "bg-white/70 text-emerald-800" },
  likely: { label: "Sponsors H-1B", className: "bg-white/70 text-emerald-800" },
  no: { label: "No sponsorship", className: "bg-white/70 text-rose-700" },
};

/** Card colors follow the AI's verdict, so the strongest fits stand out at a glance. */
const TONE: Record<string, { card: string; ring: string; label: string }> = {
  strong: { card: "bg-emerald-50 border-emerald-200", ring: "#059669", label: "Strong fit" },
  good: { card: "bg-sky-50 border-sky-200", ring: "#0284c7", label: "Good fit" },
  stretch: { card: "bg-amber-50 border-amber-200", ring: "#d97706", label: "Stretch" },
  weak: { card: "bg-rose-50 border-rose-200", ring: "#e11d48", label: "Weak fit" },
  none: { card: "bg-slate-50 border-slate-200", ring: "#64748b", label: "Not reviewed yet" },
};

const MET: Record<string, { label: string; className: string }> = {
  yes: { label: "Meets", className: "bg-emerald-50 text-emerald-700" },
  partial: { label: "Partly", className: "bg-amber-50 text-amber-800" },
  no: { label: "Missing", className: "bg-rose-50 text-rose-700" },
};

const isGreenhouse = (m: MatchView) => m.key.startsWith("greenhouse:");
const firstSentence = (s: string) => s.match(/^.*?[.!?](\s|$)/)?.[0].trim() ?? s;

function ScoreRing({ score, color, label }: { score: number; color: string; label: string }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid h-14 w-14 shrink-0 place-items-center" title={label}>
      <svg viewBox="0 0 48 48" className="absolute inset-0 -rotate-90">
        <circle cx="24" cy="24" r={r} fill="none" stroke="rgba(15,23,42,0.08)" strokeWidth="4" />
        <circle cx="24" cy="24" r={r} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(c * Math.min(score, 100)) / 100} ${c}`} />
      </svg>
      <div className="text-center leading-none">
        <span className="text-sm font-semibold text-slate-900">{Math.round(score)}</span>
        <span className="block text-[9px] text-slate-500">%</span>
      </div>
    </div>
  );
}

function Details({ m, status, onClose, onStatus }: { m: MatchView; status: string | null | undefined; onClose: () => void; onStatus: (s: string) => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  const tone = TONE[m.fit?.verdict ?? "none"];
  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-slate-950/20" onClick={onClose}>
      <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-8 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <CompanyAvatar name={m.company} size="h-11 w-11" />
            <div>
              <p className="text-sm text-slate-500">{m.company}</p>
              <h2 className="text-xl font-semibold tracking-tight">{m.title}</h2>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <p className="mt-3 text-sm text-slate-600">
          {m.locations.join(" · ") || "Location not listed"}
          {m.compensation && ` · ${m.compensation}`}
        </p>
        <div className="mt-6 flex items-center gap-4 rounded-2xl border border-slate-200 p-4">
          <ScoreRing score={m.fit?.score ?? m.score} color={tone.ring} label={tone.label} />
          <div>
            <p className="font-medium">{m.fit ? tone.label : "Keyword match"}</p>
            <p className="text-sm text-slate-600">{m.fit ? m.fit.summary : "The AI hasn't read this posting against your resume yet."}</p>
          </div>
        </div>
        {m.fit && (
          <section className="mt-6">
            <h3 className="eyebrow mb-3">How you compare</h3>
            <ul className="space-y-2">
              {m.fit.requirements.map((r, i) => (
                <li key={i} className="flex gap-2 text-sm">
                  <span className={`chip h-fit shrink-0 ${MET[r.met].className}`}>{MET[r.met].label}</span>
                  <span>
                    <span className="text-slate-900">{r.text}</span>
                    {r.importance === "nice" && <span className="text-slate-400"> (preferred)</span>}
                    {r.evidence && <span className="block text-xs text-slate-500">{r.evidence}</span>}
                  </span>
                </li>
              ))}
            </ul>
            {m.fit.gaps.length > 0 && <p className="mt-3 text-sm text-slate-600"><span className="font-medium">To strengthen your case:</span> {m.fit.gaps.join(" ")}</p>}
          </section>
        )}
        {m.matchedSkills.length > 0 && (
          <section className="mt-6">
            <h3 className="eyebrow mb-2">Your matching skills</h3>
            <div className="flex flex-wrap gap-1.5">
              {m.matchedSkills.map((s) => <span key={s} className="chip bg-slate-100 text-slate-700">{s}</span>)}
            </div>
          </section>
        )}
        <div className="mt-8 flex flex-wrap gap-2">
          <a href={safeUrl(m.url)} target="_blank" rel="noopener noreferrer" className="btn-secondary">Open posting ↗</a>
          <Link href={`/tailor/${encodeURIComponent(m.key)}`} className="btn-secondary">Tailor resume</Link>
          {status === "applied" ? (
            <button className="btn-ghost" onClick={() => onStatus("remove")}>Undo applied</button>
          ) : (
            <button className="btn-ghost" onClick={() => onStatus("applied")}>I applied myself</button>
          )}
        </div>
      </div>
    </div>
  );
}

export function MatchList({ matches, needsSponsorship, minVerdict, canAutoApply }: {
  matches: MatchView[];
  needsSponsorship: boolean;
  minVerdict: string;
  canAutoApply: boolean;
}) {
  const router = useRouter();
  const [statuses, setStatuses] = useState<Record<string, string | null>>(() => Object.fromEntries(matches.map((m) => [m.key, m.status])));
  const [view, setView] = useState<View>("review");
  const [fitFilter, setFitFilter] = useState<FitFilter>("any");
  const [sort, setSort] = useState<Sort>("fit");
  const [query, setQuery] = useState("");
  const [newOnly, setNewOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [message, setMessage] = useState<string | null>(null);
  const [open, setOpen] = useState<MatchView | null>(null);
  const [applying, setApplying] = useState<Record<string, boolean>>({});
  const [topBusy, setTopBusy] = useState(false);

  const queued = (m: MatchView) =>
    isGreenhouse(m) && !statuses[m.key] && (m.fit?.verdict === "strong" || (minVerdict !== "strong" && m.fit?.verdict === "good"));

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = matches.filter((m) => {
      const status = statuses[m.key];
      if (view === "review" && (status || m.appliedToRepost)) return false;
      if (view === "saved" && status !== "saved") return false;
      if (fitFilter === "strong" && m.fit?.verdict !== "strong") return false;
      if (fitFilter === "good" && m.fit?.verdict !== "strong" && m.fit?.verdict !== "good") return false;
      if (newOnly && !m.isNew) return false;
      if (q && !`${m.title} ${m.company} ${m.locations.join(" ")}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (sort === "newest") list.sort((a, b) => (b.postedAt ?? "").localeCompare(a.postedAt ?? ""));
    return list;
  }, [matches, statuses, view, fitFilter, sort, query, newOnly]);

  async function setStatus(m: MatchView, status: string, force = false) {
    setMessage(null);
    const result = await postJson("/api/applications", { jobKey: m.key, status, force });
    if (result.ok) {
      setStatuses((s) => ({ ...s, [m.key]: status === "remove" ? null : status }));
      if (status === "applied") setMessage(`Marked ${m.title} at ${m.company} as applied.`);
      return;
    }
    if (result.status === 409 && result.data?.duplicate) {
      if (window.confirm(`${result.error}\n\nMark this one as applied anyway?`)) await setStatus(m, status, true);
      return;
    }
    setMessage(result.error);
  }

  async function applyNow(m: MatchView) {
    if (!window.confirm(`Submit your application to ${m.title} at ${m.company} now? LeoPad fills in the form with your answers and sends it.`)) return;
    setApplying((a) => ({ ...a, [m.key]: true }));
    setMessage(`Applying to ${m.title} at ${m.company}… this takes about a minute.`);
    const result = await postJson<{ status: string; reason: string }>("/api/apply/job", { jobKey: m.key, mode: "submit" });
    setApplying((a) => ({ ...a, [m.key]: false }));
    if (!result.ok) return setMessage(result.error);
    if (result.data.status === "submitted") setStatuses((s) => ({ ...s, [m.key]: "applied" }));
    setMessage(`${m.company}: ${result.data.reason}`);
    router.refresh();
  }

  async function applyTop() {
    setTopBusy(true);
    setMessage(null);
    const result = await postJson<{ started: string[] }>("/api/apply/top", {});
    setTopBusy(false);
    setMessage(result.ok ? `Applying now: ${result.data.started.join("; ")}. They show up under Activity as each one finishes.` : result.error);
  }

  const counts = {
    review: matches.filter((m) => !statuses[m.key] && !m.appliedToRepost).length,
    saved: matches.filter((m) => statuses[m.key] === "saved").length,
    all: matches.length,
  };

  return (
    <div className="space-y-5">
      <input
        className="input rounded-full px-5 py-3 text-base"
        placeholder="Search by title, company or city"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setLimit(PAGE);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        {(["review", "saved", "all"] as const).map((v) => (
          <button key={v} className={view === v ? "pill-active" : "pill"} onClick={() => { setView(v); setLimit(PAGE); }}>
            {v === "review" ? "To review" : v === "saved" ? "Saved" : "All"}
            <span className={view === v ? "text-white/60" : "text-slate-400"}>{counts[v]}</span>
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-slate-200" />
        <select className="pill appearance-none pr-7" value={fitFilter} onChange={(e) => setFitFilter(e.target.value as FitFilter)} aria-label="Fit">
          <option value="any">Any fit</option>
          <option value="good">Good or strong fit</option>
          <option value="strong">Strong fit only</option>
        </select>
        <button className={newOnly ? "pill-active" : "pill"} onClick={() => setNewOnly((n) => !n)}>New this week</button>
        <div className="ml-auto flex items-center gap-3">
          <select className="bg-transparent text-sm text-slate-600 outline-none" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
            <option value="fit">Sort: Best fit</option>
            <option value="newest">Sort: Newest</option>
          </select>
          <button
            className="btn-primary"
            onClick={applyTop}
            disabled={topBusy || !canAutoApply}
            title={canAutoApply ? `Sends your ${TOP_COUNT} best queued jobs now, within today's limit.` : "Finish your answers on the Answers page to turn this on."}
          >
            {topBusy ? "Starting…" : `Auto-apply top ${TOP_COUNT}`}
          </button>
        </div>
      </div>

      {message && <p className="rounded-2xl bg-slate-100 px-4 py-2.5 text-sm text-slate-800">{message}</p>}

      {visible.length === 0 && (
        <div className="card p-10 text-center text-slate-500">{view === "saved" ? "Nothing saved yet." : "No roles match these filters."}</div>
      )}

      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {visible.slice(0, limit).map((m) => {
          const status = statuses[m.key];
          const tone = TONE[m.fit?.verdict ?? "none"];
          const sponsorship = SPONSORSHIP[m.sponsorship] ?? { label: "", className: "" };
          return (
            <li key={m.key} className={`flex flex-col overflow-hidden rounded-2xl border ${tone.card}`}>
              <div className="flex flex-1 flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 text-sm text-slate-600">
                    <p className="truncate">{m.locations.slice(0, 2).join(" / ") || "Location not listed"}{m.locations.length > 2 && ` +${m.locations.length - 2}`}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {m.compensation && <span className="chip bg-white/70 text-slate-700">{m.compensation}</span>}
                      {m.isNew && <span className="chip bg-white/70 text-amber-800">New</span>}
                      {m.sponsorship !== "unknown" && (needsSponsorship || m.sponsorship !== "no") && <span className={`chip ${sponsorship.className}`}>{sponsorship.label}</span>}
                      {queued(m) && <span className="chip bg-slate-950 text-white">In auto-apply queue</span>}
                      {m.appliedToRepost && <span className="chip bg-white/70 text-amber-800">Repost of one you applied to</span>}
                    </div>
                  </div>
                  <ScoreRing score={m.fit?.score ?? m.score} color={tone.ring} label={m.fit ? tone.label : "Keyword match; not reviewed yet"} />
                </div>
                <h3 className="mt-3 text-lg font-semibold leading-snug tracking-tight text-slate-950">{m.title}</h3>
                <p className="mt-1.5 line-clamp-2 text-sm text-slate-600">
                  {m.fit ? `${tone.label}. ${firstSentence(m.fit.summary)}` : `Matches ${m.matchedSkills.slice(0, 4).join(", ") || "your target titles"}.`}
                </p>
              </div>
              <div className="grid grid-cols-2 border-t border-slate-900/5 text-sm text-slate-600">
                <button className="py-2 hover:bg-white/60" onClick={() => setStatus(m, status === "saved" ? "remove" : "saved")}>
                  {status === "saved" ? "Saved ✓" : "Save"}
                </button>
                <button className="border-l border-slate-900/5 py-2 hover:bg-white/60" onClick={() => setOpen(m)}>Details</button>
              </div>
              <div className="flex items-center justify-between gap-2 bg-white px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <CompanyAvatar name={m.company} size="h-8 w-8" />
                  <span className="truncate text-sm font-medium">{m.company}</span>
                </div>
                {status === "applied" || status === "interviewing" || status === "offer" ? (
                  <span className="chip bg-emerald-50 text-emerald-700">✓ Applied</span>
                ) : (
                  <div className="flex shrink-0 gap-1.5">
                    <button className="btn-secondary px-3 py-1.5" onClick={() => setStatus(m, status === "skipped" ? "remove" : "skipped")}>
                      {status === "skipped" ? "Undo" : "Pass"}
                    </button>
                    {isGreenhouse(m) && canAutoApply ? (
                      <button className="btn-primary px-3 py-1.5" disabled={applying[m.key]} onClick={() => applyNow(m)}>
                        {applying[m.key] ? "Applying…" : "Apply now"}
                      </button>
                    ) : (
                      <a href={safeUrl(m.applyUrl || m.url)} target="_blank" rel="noopener noreferrer" className="btn-primary px-3 py-1.5">Apply ↗</a>
                    )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {visible.length > limit && (
        <div className="text-center">
          <button className="btn-secondary" onClick={() => setLimit((l) => l + PAGE)}>Show more ({visible.length - limit} left)</button>
        </div>
      )}
      {open && (
        <Details m={open} status={statuses[open.key]} onClose={() => setOpen(null)} onStatus={(s) => setStatus(open, s)} />
      )}
    </div>
  );
}
