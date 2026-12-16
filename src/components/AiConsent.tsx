"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/core/client";

export const AI_DISCLOSURE =
  "LeoPad sends your resume and the job description to an AI model, through OpenRouter, to read your resume, compare the two and tailor your resume. Your email, phone, street address and profile links are removed first. Nothing is sent until you turn this on, and you can turn it off anytime in Settings, Auto-apply.";

function useConsent() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function set(enabled: boolean) {
    setBusy(true);
    setError(null);
    const result = await postJson("/api/ai-consent", { enabled });
    setBusy(false);
    if (result.ok) router.refresh();
    else setError(result.error);
  }
  return { busy, error, set };
}

export function AiConsentCard({ purpose }: { purpose: string }) {
  const { busy, error, set } = useConsent();
  return (
    <div className="card border-slate-300 bg-slate-100/60 p-5 print:hidden">
      <h2 className="font-semibold">{purpose}</h2>
      <p className="mt-1 text-sm text-slate-700">{AI_DISCLOSURE}</p>
      <div className="mt-3 flex items-center gap-3">
        <button className="btn-primary" disabled={busy} onClick={() => set(true)}>
          {busy ? "Turning on…" : "Turn on AI reviews"}
        </button>
        {error && <span className="text-sm text-rose-600">{error}</span>}
      </div>
    </div>
  );
}

export function AiConsentToggle({ enabled }: { enabled: boolean }) {
  const { busy, error, set } = useConsent();
  return (
    <section className="space-y-4 border-b border-slate-100 py-7 first:pt-0">
      <h3 className="font-display text-xl">AI reviews and tailoring</h3>
      <p className="text-sm text-slate-600">{AI_DISCLOSURE}</p>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" className="h-4 w-4" checked={enabled} disabled={busy} onChange={(e) => set(e.target.checked)} />
        <span className="font-medium">Use AI to review jobs and tailor my resume</span>
      </label>
      {error && <p className="text-sm text-rose-600">{error}</p>}
    </section>
  );
}
