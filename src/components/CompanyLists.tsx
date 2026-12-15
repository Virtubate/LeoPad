"use client";

import { useState } from "react";
import { postJson } from "@/lib/core/client";
import { TagInput } from "./TagInput";

/** The companies auto-apply is limited to, and the ones it never applies to. Each saves as it changes. */
export function CompanyLists({ only, avoid }: { only: string[]; avoid: string[] }) {
  const [lists, setLists] = useState({ onlyCompanies: only, skipCompanies: avoid });
  const [error, setError] = useState<string | null>(null);

  async function save(key: keyof typeof lists, value: string[]) {
    setLists((l) => ({ ...l, [key]: value }));
    const result = await postJson("/api/apply/settings", { [key]: value });
    setError(result.ok ? null : result.error);
  }

  return (
    <>
      <div>
        <label className="label" htmlFor="only-companies">Only apply to</label>
        <TagInput id="only-companies" value={lists.onlyCompanies} placeholder="Company name, then Enter" onChange={(v) => save("onlyCompanies", v)} />
        <p className="hint">Leave empty to apply anywhere that fits. When set, auto-apply sends applications only to these companies.</p>
      </div>
      <div>
        <label className="label" htmlFor="avoid-companies">Avoid</label>
        <TagInput id="avoid-companies" value={lists.skipCompanies} placeholder="Company name, then Enter" onChange={(v) => save("skipCompanies", v)} />
        <p className="hint">Auto-apply never applies to these, even when they&apos;re also on the list above. You can still apply yourself from Jobs.</p>
      </div>
      {error && <p className="text-sm text-rose-600">{error}</p>}
    </>
  );
}
