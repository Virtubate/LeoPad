"use client";

import { Check, ChevronRight } from "lucide-react";
import { useState } from "react";
import type { Tailoring } from "@/lib/autoapply/store";

/** What tailoring changed in the resume that was sent: reordering notes and each reworded line, before and after. */
export function ResumeChanges({ tailoring }: { tailoring: Tailoring | null }) {
  const [open, setOpen] = useState(false);
  if (!tailoring) return <span className="text-slate-400">Original resume, not tailored</span>;
  const edits = tailoring.edits ?? [];
  return (
    <div className="basis-full">
      <button type="button" className="inline-flex items-center gap-1 text-slate-900 hover:underline" onClick={() => setOpen((o) => !o)}>
        <ChevronRight className={`h-3 w-3 transition ${open ? "rotate-90" : ""}`} />
        What changed in the resume{edits.length ? ` (${edits.length} reworded)` : " (reordered only)"}
      </button>
      {open && (
        <div className="mt-2 space-y-3 rounded-xl border border-slate-200 bg-white p-3 font-normal">
          <PostingKeywords keywords={tailoring.keywords ?? []} missing={tailoring.missing ?? []} />
          {tailoring.changes.length > 0 && (
            <ul className="list-disc space-y-1 pl-4 text-slate-600">
              {tailoring.changes.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          )}
          {edits.map((e, i) => (
            <div key={i}>
              <p className="eyebrow mb-1">{e.where}</p>
              {e.before ? <p className="text-slate-500 line-through decoration-slate-300">{e.before}</p> : <p className="text-slate-400">New for this job:</p>}
              <p className="mt-0.5 rounded bg-amber-50 px-1.5 py-1 text-slate-900">{e.after}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The posting's key terms the tailored resume uses, and the ones the resume doesn't back. */
export function PostingKeywords({ keywords, missing }: { keywords: { term: string; covered: boolean }[]; missing: string[] }) {
  if (!keywords.length && !missing.length) return null;
  const used = keywords.filter((k) => k.covered);
  return (
    <div className="space-y-2 text-sm">
      {keywords.length > 0 && (
        <div>
          <p className="eyebrow mb-1">Posting keywords in the resume · {used.length} of {keywords.length}</p>
          <div className="flex flex-wrap gap-1.5">
            {keywords.map((k) => (
              <span
                key={k.term}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${k.covered ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-500"}`}
              >
                {k.covered && <Check className="h-3 w-3" />}
                {k.term}
              </span>
            ))}
          </div>
        </div>
      )}
      {missing.length > 0 && (
        <div>
          <p className="eyebrow mb-1">Asked for, not in your resume</p>
          <div className="flex flex-wrap gap-1.5">
            {missing.map((m) => (
              <span key={m} className="rounded-full border border-dashed border-slate-300 px-2 py-0.5 text-xs text-slate-500">{m}</span>
            ))}
          </div>
          <p className="hint mt-1">If you have done these, add them to your resume so future applications can use them.</p>
        </div>
      )}
    </div>
  );
}
