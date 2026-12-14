"use client";

import { useState } from "react";
import { timeAgo } from "@/lib/core/client";
import { CompanyAvatar } from "./CompanyAvatar";

interface Board {
  source: string;
  name: string;
  jobs: number;
  checked: string | null;
  failing: boolean;
}

const LABEL: Record<string, string> = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby" };

export function BoardList({ boards }: { boards: Board[] }) {
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("all");
  const shown = boards.filter((b) => (source === "all" || b.source === source) && b.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="eyebrow mr-2">Companies LeoPad watches</h2>
        {["all", "greenhouse", "lever", "ashby"].map((s) => (
          <button key={s} type="button" className={source === s ? "pill-active" : "pill"} onClick={() => setSource(s)}>
            {s === "all" ? `All ${boards.length}` : LABEL[s]}
          </button>
        ))}
        <input className="input ml-auto w-60 rounded-full py-1.5" placeholder="Search companies" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {shown.map((b) => (
          <div key={`${b.source}-${b.name}`} className="flex items-center gap-3 rounded-xl border border-slate-100 px-3 py-2.5">
            <CompanyAvatar name={b.name} size="h-8 w-8" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{b.name}</p>
              <p className="truncate text-xs text-slate-500">
                {LABEL[b.source] ?? b.source} · {b.jobs} open{b.failing ? " · couldn't read last time" : b.checked ? ` · ${timeAgo(b.checked)}` : ""}
              </p>
            </div>
          </div>
        ))}
        {!shown.length && <p className="text-sm text-slate-400">No companies match.</p>}
      </div>
    </section>
  );
}
