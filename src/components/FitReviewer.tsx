"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { postJson } from "@/lib/client";

interface Status {
  remaining: number;
  reviewedToday: number;
  available: boolean;
  consented: boolean;
  backlogFull: boolean;
}

const MAX_ROUNDS = 20;

/** Reads the top matches' job descriptions against the resume, a few at a time, while the page is open. */
export function FitReviewer({ initial, dailyLimit }: { initial: Status; dailyLimit: number }) {
  const router = useRouter();
  const [status, setStatus] = useState(initial);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const [total] = useState(initial.remaining);

  useEffect(() => {
    if (started.current || !initial.available || !initial.consented || initial.backlogFull || initial.remaining === 0 || initial.reviewedToday >= dailyLimit) return;
    started.current = true;
    void (async () => {
      setRunning(true);
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const result = await postJson<Status & { reviewed: number; failed: number }>("/api/fits", {});
        if (!result.ok) {
          setError(result.error);
          break;
        }
        setStatus(result.data);
        if (result.data.reviewed > 0) router.refresh();
        if (result.data.reviewed === 0 || result.data.backlogFull || result.data.remaining === 0 || result.data.reviewedToday >= dailyLimit) break;
      }
      setRunning(false);
    })();
  }, [initial, dailyLimit, router]);

  if (!status.available || !status.consented) return null;
  if (running) {
    const done = Math.max(total - status.remaining, 0);
    return (
      <div className="flex items-center gap-3 text-sm text-slate-600">
        <span>AI is reading your top matches… {done} of {total} done</span>
        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all"
            style={{ width: `${Math.round((done / Math.max(total, 1)) * 100)}%` }}
          />
        </div>
      </div>
    );
  }
  if (error) return <p className="text-sm text-rose-600">{error}</p>;
  if (status.remaining > 0 && status.reviewedToday >= dailyLimit) {
    return <p className="text-sm text-slate-500">Reviewed {dailyLimit} jobs today. The rest are reviewed tomorrow.</p>;
  }
  return null;
}
