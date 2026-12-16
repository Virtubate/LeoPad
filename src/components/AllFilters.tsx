"use client";

import { ChevronRight, Search, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { LEVELS, NO_FILTERS, POSTED_WITHIN, WORKPLACES, type JobFilters } from "@/lib/jobs/filters";
import { TagInput } from "./TagInput";

export type FitFilter = "any" | "good" | "strong";

interface Draft {
  filters: JobFilters;
  fit: FitFilter;
}

const FIT_LABEL: Record<FitFilter, string> = { any: "Any fit", good: "Good or strong", strong: "Strong only" };
const within = (days: number) => (days === 1 ? "Last 24 hours" : `Last ${days} days`);
const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
const short = (items: string[]) => (items.length > 2 ? `${items.slice(0, 2).join(", ")} +${items.length - 2}` : items.join(", "));

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} className={`${on ? "pill-active" : "pill"} py-1 text-sm`} onClick={onClick}>
      {children}
    </button>
  );
}

function Tick({ checked, onChange, children }: { checked: boolean; onChange: (next: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex items-center gap-2.5 text-sm text-slate-700">
      <input type="checkbox" className="h-4 w-4 accent-slate-900" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

/**
 * Every Jobs filter in one side panel. Changes are tried out here, with a running count of the
 * jobs they leave, and only take effect (and are remembered) when "Show jobs" is pressed.
 */
export function AllFilters({ filters, fit, places, companies, count, onApply, onClose }: {
  filters: JobFilters;
  fit: FitFilter;
  places: string[];
  companies: string[];
  /** How many jobs a set of filters would show. */
  count: (filters: JobFilters, fit: FitFilter) => number;
  onApply: (filters: JobFilters, fit: FitFilter) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>({ filters, fit });
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const f = draft.filters;
  const set = <K extends keyof JobFilters>(key: K, value: JobFilters[K]) => setDraft((d) => ({ ...d, filters: { ...d.filters, [key]: value } }));

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  const quick: { label: string; on: boolean; flip: () => void }[] = [
    { label: "Remote", on: f.workplaces.includes("Remote"), flip: () => set("workplaces", toggle(f.workplaces, "Remote")) },
    { label: "Lists pay", on: f.payListed, flip: () => set("payListed", !f.payListed) },
    { label: "Known visa sponsors", on: f.sponsorsOnly, flip: () => set("sponsorsOnly", !f.sponsorsOnly) },
    { label: "Posted this week", on: f.postedWithin === 7, flip: () => set("postedWithin", f.postedWithin === 7 ? null : 7) },
    { label: "Good fits or better", on: draft.fit !== "any", flip: () => setDraft((d) => ({ ...d, fit: d.fit === "any" ? "good" : "any" })) },
  ];

  const sections: { id: string; label: string; words: string; value: string; body: ReactNode }[] = [
    {
      id: "location", label: "Location", words: "where city state place", value: short(f.where),
      body: (
        <>
          <TagInput id="filter-where" value={f.where} placeholder="Start typing a city or state" suggestions={places} maxSuggestions={12} onChange={(v) => set("where", v)} />
          <p className="hint">Pick a place below, or press Enter to use what you typed. Shows jobs in any of these places.</p>
        </>
      ),
    },
    {
      id: "role", label: "Role", words: "title keyword job name", value: short([...f.titleWords, ...f.hideTitleWords.map((w) => `not ${w}`)]),
      body: (
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="filter-title">Title includes</label>
            <TagInput id="filter-title" value={f.titleWords} placeholder="Analyst, product owner…" onChange={(v) => set("titleWords", v)} />
            <p className="hint">Any one of these words in the job title is enough.</p>
          </div>
          <div>
            <label className="label" htmlFor="filter-title-hide">Hide titles with</label>
            <TagInput id="filter-title-hide" value={f.hideTitleWords} placeholder="Director, intern…" onChange={(v) => set("hideTitleWords", v)} />
          </div>
        </div>
      ),
    },
    {
      id: "level", label: "Level and experience", words: "seniority years entry mid senior junior",
      value: short([...f.levels, ...(f.maxYears === null ? [] : [`up to ${f.maxYears} years`])]),
      body: (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {LEVELS.map((l) => <Choice key={l} on={f.levels.includes(l)} onClick={() => set("levels", toggle(f.levels, l))}>{l}</Choice>)}
          </div>
          <div>
            <label className="label" htmlFor="filter-years">Experience asked for</label>
            <select id="filter-years" className="input" value={f.maxYears ?? ""} onChange={(e) => set("maxYears", e.target.value ? Number(e.target.value) : null)}>
              <option value="">Any experience</option>
              {[2, 4, 6, 8, 10].map((y) => <option key={y} value={y}>{y} years or fewer</option>)}
            </select>
          </div>
          {f.maxYears !== null && <Tick checked={f.yearsStated} onChange={(v) => set("yearsStated", v)}>Hide jobs that don&apos;t say how many years</Tick>}
        </div>
      ),
    },
    {
      id: "pay", label: "Pay", words: "salary compensation money",
      value: short([...(f.minPay ? [`$${f.minPay / 1000}K or more`] : []), ...(f.payListed ? ["lists pay"] : [])]),
      body: (
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="filter-pay">Yearly pay</label>
            <select id="filter-pay" className="input" value={f.minPay} onChange={(e) => set("minPay", Number(e.target.value))}>
              <option value={0}>Any pay</option>
              {[80_000, 100_000, 120_000, 150_000, 180_000, 200_000].map((n) => <option key={n} value={n}>${n / 1000}K or more</option>)}
            </select>
          </div>
          <Tick checked={f.payListed} onChange={(v) => set("payListed", v)}>Only jobs that list their pay</Tick>
        </div>
      ),
    },
    {
      id: "eligibility", label: "Eligibility", words: "visa sponsorship h-1b h1b work authorization", value: f.sponsorsOnly ? "Known visa sponsors" : "",
      body: (
        <>
          <Tick checked={f.sponsorsOnly} onChange={(v) => set("sponsorsOnly", v)}>Only companies known to sponsor visas</Tick>
          <p className="hint">Most postings don&apos;t say either way, so this hides a lot.</p>
        </>
      ),
    },
    {
      id: "company", label: "Company", words: "employer organization", value: short([...f.companies, ...f.hideCompanies.map((c) => `not ${c}`)]),
      body: (
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="filter-company">Only these companies</label>
            <TagInput id="filter-company" value={f.companies} placeholder="Start typing a company" suggestions={companies} maxSuggestions={12} onChange={(v) => set("companies", v)} />
          </div>
          <div>
            <label className="label" htmlFor="filter-company-hide">Hide these companies</label>
            <TagInput id="filter-company-hide" value={f.hideCompanies} placeholder="Start typing a company" suggestions={companies} maxSuggestions={12} whenTyping onChange={(v) => set("hideCompanies", v)} />
            <p className="hint">This only changes what you see here. What auto-apply may send to is set in Settings, Job preferences.</p>
          </div>
        </div>
      ),
    },
    {
      id: "setting", label: "Work setting", words: "remote hybrid on-site office workplace", value: short(f.workplaces),
      body: (
        <div className="flex flex-wrap gap-1.5">
          {WORKPLACES.map((w) => <Choice key={w} on={f.workplaces.includes(w)} onClick={() => set("workplaces", toggle(f.workplaces, w))}>{w}</Choice>)}
        </div>
      ),
    },
    {
      id: "posted", label: "Posted", words: "date recent new days feed", value: f.postedWithin === null ? "" : within(f.postedWithin),
      body: (
        <div className="flex flex-wrap gap-1.5">
          <Choice on={f.postedWithin === null} onClick={() => set("postedWithin", null)}>Any time</Choice>
          {POSTED_WITHIN.map((d) => <Choice key={d} on={f.postedWithin === d} onClick={() => set("postedWithin", d)}>{within(d)}</Choice>)}
        </div>
      ),
    },
    {
      id: "fit", label: "AI fit", words: "match score strong good review", value: draft.fit === "any" ? "" : FIT_LABEL[draft.fit],
      body: (
        <div className="flex flex-wrap gap-1.5">
          {(["any", "good", "strong"] as const).map((v) => <Choice key={v} on={draft.fit === v} onClick={() => setDraft((d) => ({ ...d, fit: v }))}>{FIT_LABEL[v]}</Choice>)}
        </div>
      ),
    },
  ];
  const q = query.trim().toLowerCase();
  const shown = sections.filter((s) => !q || `${s.label} ${s.words}`.toLowerCase().includes(q));
  const total = count(draft.filters, draft.fit);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/20" onClick={onClose}>
      <div role="dialog" aria-label="All filters" className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 pb-3 pt-6">
          <h2 className="font-display text-xl">All filters</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X className="h-5 w-5" strokeWidth={1.8} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 pb-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-10" placeholder="Search filters, e.g. visa, pay, remote" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          {!q && (
            <>
              <p className="eyebrow mb-2 mt-5">Quick picks</p>
              <div className="flex flex-wrap gap-1.5">
                {quick.map((p) => <Choice key={p.label} on={p.on} onClick={p.flip}>{p.label}</Choice>)}
              </div>
            </>
          )}
          <ul className="mt-5 divide-y divide-slate-100 border-y border-slate-100">
            {shown.map((s) => {
              const expanded = open === s.id || (q !== "" && shown.length === 1);
              return (
                <li key={s.id}>
                  <button type="button" aria-expanded={expanded} className="flex w-full items-center gap-2 py-3.5 text-left" onClick={() => setOpen(expanded ? null : s.id)}>
                    <ChevronRight className={`h-4 w-4 shrink-0 text-slate-400 transition ${expanded ? "rotate-90" : ""}`} />
                    <span className="text-sm font-medium text-slate-950">{s.label}</span>
                    <span className={`ml-auto max-w-[55%] truncate text-sm ${s.value ? "text-slate-900" : "text-slate-400"}`}>{s.value || "Any"}</span>
                  </button>
                  {expanded && <div className="pb-5 pl-6">{s.body}</div>}
                </li>
              );
            })}
          </ul>
          {shown.length === 0 && <p className="mt-5 text-sm text-slate-500">No filter by that name.</p>}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-6 py-4">
          <button type="button" className="btn-ghost" onClick={() => setDraft({ filters: NO_FILTERS, fit: "any" })}>Clear all</button>
          <button type="button" className="btn-primary px-5" onClick={() => onApply(draft.filters, draft.fit)}>
            {total === 0 ? "No jobs match" : `Show ${total.toLocaleString("en-US")} ${total === 1 ? "job" : "jobs"}`}
          </button>
        </div>
      </div>
    </div>
  );
}
