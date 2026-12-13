"use client";

import { ChevronRight } from "lucide-react";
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
