"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson, timeAgo } from "@/lib/core/client";
import { TagInput } from "./TagInput";

interface EmailAccount {
  address: string;
  status: string;
  error: string | null;
  lastSyncAt: string | null;
}

export function ApplicationEmail({ account }: { account: EmailAccount | null }) {
  const router = useRouter();
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function run(action: string, url: string, body: unknown, done: (data: Record<string, unknown>) => string) {
    setBusy(action);
    setMessage(null);
    const result = await postJson<Record<string, unknown>>(url, body);
    setBusy(null);
    if (result.ok) {
      setMessage({ ok: true, text: done(result.data) });
      setPassword("");
      router.refresh();
    } else {
      setMessage({ ok: false, text: result.error });
    }
  }

  return (
    <section id="email" className="space-y-4 border-b border-slate-100 py-7 first:pt-0">
      <h3 className="font-display text-xl">Application email</h3>
      <p className="text-sm text-slate-600">
        A Gmail account made just for job applications. LeoPad applies with this address, reads its inbox for security
        codes, and updates your Applications when companies reply. Use this same address as your email under Profile.
      </p>
      {account ? (
        <div className="space-y-2 text-sm">
          <p>
            <span className="font-medium">{account.address}</span>{" "}
            <span className={account.status === "error" ? "text-rose-600" : "text-emerald-700"}>
              {account.status === "error" ? "· can't sign in" : "· connected"}
            </span>{" "}
            <span className="text-slate-500">· checked {timeAgo(account.lastSyncAt)}</span>
          </p>
          {account.error && <p className="text-rose-600">{account.error}</p>}
          <div className="flex gap-2">
            <button
              className="btn-secondary"
              disabled={busy !== null}
              onClick={() => run("sync", "/api/email/sync", {}, (d) => `Checked the inbox. ${d.added ?? 0} new emails.`)}
            >
              {busy === "sync" ? "Checking…" : "Check inbox now"}
            </button>
            <button
              className="btn-ghost"
              disabled={busy !== null}
              onClick={() => run("disconnect", "/api/email/disconnect", {}, () => "Disconnected.")}
            >
              Disconnect
            </button>
          </div>
        </div>
      ) : (
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            run("connect", "/api/email", { address, appPassword: password }, () => "Connected.");
          }}
        >
          <div>
            <label className="label" htmlFor="app-email">Gmail address</label>
            <input id="app-email" className="input" type="email" value={address} onChange={(e) => setAddress(e.target.value)} required />
          </div>
          <div>
            <label className="label" htmlFor="app-password">App password</label>
            <input
              id="app-password"
              className="input"
              type="password"
              autoComplete="off"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <p className="hint">
              Turn on 2-Step Verification for this Gmail, then create one at myaccount.google.com/apppasswords. Stored encrypted.
            </p>
          </div>
          <div className="sm:col-span-2">
            <button className="btn-primary" disabled={busy !== null}>{busy === "connect" ? "Checking…" : "Connect"}</button>
          </div>
        </form>
      )}
      {message && <p className={`text-sm ${message.ok ? "text-emerald-700" : "text-rose-600"}`}>{message.text}</p>}
    </section>
  );
}

interface Settings {
  enabled: boolean;
  dailyLimit: number;
  minVerdict: "strong" | "good";
  skipCompanies: string[];
}

export function AutoApplySettings({ initial, ready }: { initial: Settings; ready: string | null }) {
  const [s, setS] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(next: Settings) {
    setS(next);
    setBusy(true);
    setMessage(null);
    const result = await postJson("/api/apply/settings", { enabled: next.enabled, dailyLimit: next.dailyLimit, minVerdict: next.minVerdict });
    setBusy(false);
    setMessage(result.ok ? { ok: true, text: "Saved." } : { ok: false, text: result.error });
  }

  return (
    <section id="auto-apply" className="space-y-4 border-b border-slate-100 py-7 first:pt-0">
      <h3 className="font-display text-xl">Auto-apply</h3>
      <p className="text-sm text-slate-600">
        LeoPad applies on its own to jobs whose fit review is good or strong, fills the form from these answers, and
        submits. Jobs that ask something your answers don&apos;t cover, don&apos;t sponsor visas, or don&apos;t match your
        work arrangements are skipped. Works on Greenhouse, Ashby and Lever jobs.
      </p>
      {ready && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{ready}</p>}
      <label className="flex items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="h-4 w-4"
          checked={s.enabled}
          disabled={busy || (ready !== null && !s.enabled)}
          onChange={(e) => save({ ...s, enabled: e.target.checked })}
        />
        <span className="font-medium">Apply for me automatically</span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="daily-limit">Applications per day</label>
          <select
            id="daily-limit"
            className="input"
            value={s.dailyLimit}
            disabled={busy}
            onChange={(e) => save({ ...s, dailyLimit: Number(e.target.value) })}
          >
            {[1, 3, 5, 10, 15, 20, 25].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="min-verdict">Apply to</label>
          <select
            id="min-verdict"
            className="input"
            value={s.minVerdict}
            disabled={busy}
            onChange={(e) => save({ ...s, minVerdict: e.target.value === "strong" ? "strong" : "good" })}
          >
            <option value="good">Good and strong fits</option>
            <option value="strong">Strong fits only</option>
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="skip-companies">Never auto-apply to</label>
        <TagInput
          id="skip-companies"
          value={s.skipCompanies}
          placeholder="Company name, then Enter"
          onChange={async (skipCompanies) => {
            setS({ ...s, skipCompanies });
            const result = await postJson("/api/apply/settings", { skipCompanies });
            setMessage(result.ok ? { ok: true, text: "Saved." } : { ok: false, text: result.error });
          }}
        />
        <p className="hint">You can still apply to these yourself from Jobs.</p>
      </div>
      {message && <p className={`text-sm ${message.ok ? "text-emerald-700" : "text-rose-600"}`}>{message.text}</p>}
    </section>
  );
}
