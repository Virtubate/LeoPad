"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { postJson, safeUrl } from "@/lib/client";
import { ProofLinks } from "./ApplyActivity";

export interface ApplicationRow {
  jobKey: string;
  company: string;
  title: string;
  url: string;
  status: string;
  notes: string;
  appliedAt: string | null;
  updatedAt: string;
  closed: boolean;
  /** The submission LeoPad made, when it applied automatically. */
  proof: ComponentProps<typeof ProofLinks>["attempt"] | null;
}

const STATUS_OPTIONS = ["saved", "applied", "interviewing", "offer", "rejected"];
const STATUS_STYLE: Record<string, string> = {
  saved: "bg-slate-100 text-slate-700",
  applied: "bg-indigo-100 text-indigo-800",
  interviewing: "bg-amber-100 text-amber-800",
  offer: "bg-emerald-100 text-emerald-800",
  rejected: "bg-rose-100 text-rose-700",
};

export function ApplicationsTable({ initial }: { initial: ApplicationRow[] }) {
  const [rows, setRows] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  async function update(row: ApplicationRow, patch: { status?: string; notes?: string }) {
    setError(null);
    const result = await postJson("/api/applications", {
      jobKey: row.jobKey,
      status: patch.status ?? row.status,
      notes: patch.notes,
      force: true,
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setRows((rs) =>
      rs.map((r) =>
        r.jobKey === row.jobKey
          ? {
              ...r,
              ...patch,
              appliedAt: r.appliedAt ?? (patch.status && patch.status !== "saved" ? new Date().toISOString() : null),
            }
          : r,
      ),
    );
  }

  if (rows.length === 0) {
    return (
      <div className="card p-10 text-center text-slate-600">
        No applications yet. Mark a role as applied from your{" "}
        <Link href="/dashboard" className="font-medium text-indigo-700">matches</Link>.
      </div>
    );
  }

  const counts = STATUS_OPTIONS.map((s) => ({ status: s, count: rows.filter((r) => r.status === s).length }));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {counts.map(({ status, count }) => (
          <div key={status} className="card px-4 py-3">
            <div className="text-2xl font-semibold">{count}</div>
            <div className="text-sm capitalize text-slate-500">{status}</div>
          </div>
        ))}
      </div>
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Applied</th>
              <th className="px-4 py-3">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.jobKey} className="align-top">
                <td className="px-4 py-3">
                  <a href={safeUrl(r.url)} target="_blank" rel="noopener noreferrer" className="font-medium text-slate-900 hover:text-indigo-700">
                    {r.title}
                  </a>
                  <div className="text-slate-500">
                    {r.company}
                    {r.closed && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs">Posting closed</span>}
                  </div>
                  {r.proof && <ProofLinks attempt={r.proof} />}
                </td>
                <td className="px-4 py-3">
                  <select
                    value={r.status}
                    onChange={(e) => update(r, { status: e.target.value })}
                    className={`rounded-md border-0 px-2 py-1 text-xs font-medium capitalize ${STATUS_STYLE[r.status] ?? ""}`}
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                  {r.appliedAt ? new Date(r.appliedAt).toLocaleDateString("en-US") : "—"}
                </td>
                <td className="px-4 py-3">
                  <textarea
                    defaultValue={r.notes}
                    rows={1}
                    placeholder="Recruiter name, next step…"
                    onBlur={(e) => e.target.value !== r.notes && update(r, { notes: e.target.value })}
                    className="input min-w-48 resize-y py-1.5"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
