"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/core/client";

/** Shown on every page while the watchdog has stopped sending: what went wrong, and the way to continue. */
export function HaltNotice({ reason }: { reason: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  async function resume() {
    setBusy(true);
    const result = await postJson("/api/apply/pause", { clearHalt: true });
    setBusy(false);
    if (!result.ok) return setFailed(result.error);
    router.refresh();
  }
  return (
    <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 print:hidden">
      <p className="font-semibold">Sending is stopped</p>
      <p className="mt-1">{reason}</p>
      <p className="mt-1 text-red-800">No applications go out until you resume. Open Activity to see what was sent.</p>
      <button type="button" className="pill mt-2.5 border-red-300 bg-white text-red-900" disabled={busy} onClick={resume}>
        {busy ? "Resuming…" : "Resume sending"}
      </button>
      {failed && <p className="mt-1.5">{failed}</p>}
    </div>
  );
}
