"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { postJson, timeAgo } from "@/lib/core/client";

interface Status {
  remaining: number;
  totalBoards: number;
  lastRefreshAt: string | null;
  activeJobs: number;
  busy?: boolean;
}

const MAX_ROUNDS = 20;

/** Refreshes stale boards a batch at a time while the page is open, then reloads the matches. */
export function JobsRefresher({ initial }: { initial: Status }) {
  const router = useRouter();
  const [status, setStatus] = useState(initial);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  async function run() {
    setRunning(true);
    setError(null);
    let changed = false;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const result = await postJson<Status & { refreshed: number }>("/api/jobs/refresh", {});
      if (!result.ok) {
        setError(result.error);
        break;
      }
      setStatus(result.data);
      if (result.data.refreshed > 0) changed = true;
      if (result.data.remaining === 0) break;
      if (result.data.busy) await new Promise((r) => setTimeout(r, 4000));
    }
    setRunning(false);
    if (changed) router.refresh();
  }

  useEffect(() => {
    if (!started.current && initial.remaining > 0) {
      started.current = true;
      void run();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  const done = status.totalBoards - status.remaining;
  return (
    <div className="text-right text-sm">
      {running ? (
        <div className="flex items-center gap-3">
          <span className="text-slate-600">
            Updating jobs… {done}/{status.totalBoards} companies
          </span>
          <div className="h-1.5 w-32 overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-slate-900 transition-all"
              style={{ width: `${Math.round((done / Math.max(status.totalBoards, 1)) * 100)}%` }}
            />
          </div>
        </div>
      ) : (
        <span className="text-slate-500">Jobs updated {timeAgo(status.lastRefreshAt)}</span>
      )}
      {error && <p className="mt-1 text-rose-600">{error}</p>}
    </div>
  );
}
