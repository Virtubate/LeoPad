"use client";

import { ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import type { AdminView, MemberView } from "@/lib/admin/members";
import { postJson, timeAgo } from "@/lib/core/client";

const usd = (amount: number) => (amount > 0 && amount < 0.01 ? "under $0.01" : `$${amount.toFixed(2)}`);
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Tile({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-3">
      <p className="eyebrow">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-slate-950">{value}</p>
      {note && <p className="mt-0.5 text-xs text-slate-500">{note}</p>}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="eyebrow mb-2">{title}</h4>
      {children}
    </div>
  );
}

function Counts({ items }: { items: [label: string, value: number][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-3 border-b border-slate-100 py-1">
          <dt className="text-slate-500">{label}</dt>
          <dd className="font-medium tabular-nums text-slate-950">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function status(m: MemberView): { label: string; className: string } {
  if (m.disabled) return { label: "Turned off", className: "bg-rose-50 text-rose-700" };
  if (!m.joinedAt) return { label: "Invited", className: "bg-amber-50 text-amber-800" };
  if (m.autoApply.enabled) return { label: m.autoApply.pausedUntil ? "Paused" : "Applying", className: "bg-emerald-50 text-emerald-700" };
  return { label: "Auto-apply off", className: "bg-slate-100 text-slate-600" };
}

function Person({ member: m, days }: { member: MemberView; days: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(m.fullName);
  const [limit, setLimit] = useState(String(m.dailyLimit));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const state = status(m);
  const changed = name.trim() !== m.fullName || (!m.isAdmin && Number(limit) !== m.dailyLimit);

  async function send(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setMessage(null);
    const result = await postJson("/api/admin/members", { email: m.email, ...body });
    setBusy(false);
    setMessage(result.ok ? { ok: true, text: done } : { ok: false, text: result.error });
    if (result.ok) router.refresh();
  }

  return (
    <li>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-100 text-sm font-medium text-slate-700">
          {(m.fullName || m.email).slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-950">
            <span className="truncate">{m.fullName || m.email}</span>
            {m.isAdmin && <span className="chip bg-slate-950 text-white">Admin</span>}
            <span className={`chip ${state.className}`}>{state.label}</span>
          </span>
          <span className="block truncate text-xs text-slate-500">{m.email}</span>
        </span>
        <span className="hidden text-right text-xs text-slate-500 sm:block">
          <span className="block text-sm font-medium tabular-nums text-slate-950">{m.joinedAt ? `${m.activity.sentToday} of ${m.dailyLimit} today` : `${m.dailyLimit} a day`}</span>
          {m.joinedAt ? `${usd(m.usage.costUsd)} AI in ${days} days` : "Hasn't signed up yet"}
        </span>
        <ChevronRight className={`h-4 w-4 shrink-0 text-slate-400 transition ${open ? "rotate-90" : ""}`} />
      </button>

      {open && (
        <div className="space-y-6 border-t border-slate-100 bg-slate-50/60 px-4 py-5">
          <div className="grid gap-4 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
            <div>
              <label className="label" htmlFor={`name-${m.email}`}>Full name</label>
              <input id={`name-${m.email}`} className="input" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor={`limit-${m.email}`}>Applications per day</label>
              <input id={`limit-${m.email}`} type="number" min={1} max={25} className="input" value={limit} disabled={m.isAdmin} onChange={(e) => setLimit(e.target.value)} />
            </div>
            <button type="button" className="btn-primary" disabled={busy || !changed} onClick={() => send({ action: "update", fullName: name, ...(!m.isAdmin && { dailyLimit: Number(limit) }) }, "Saved.")}>
              Save
            </button>
          </div>
          <p className="hint -mt-3">
            {m.isAdmin
              ? "This is your own account. You set your daily limit in Auto-apply."
              : "The most LeoPad sends for them in a day. They see it in their Auto-apply settings and can't change it; they can still turn auto-apply on or off and pause it."}
          </p>

          {m.joinedAt ? (
            <>
              <div className="grid gap-3 sm:grid-cols-4">
                <Tile label="Sent today" value={`${m.activity.sentToday} of ${m.dailyLimit}`} />
                <Tile label="Sent in 7 days" value={m.activity.sent7d} />
                <Tile label={`AI cost, ${days} days`} value={usd(m.usage.costUsd)} note={`${usd(m.usage.costToday)} today`} />
                <Tile label="Waiting on them" value={m.questionsWaiting} note={m.questionsWaiting === 1 ? "question" : "questions"} />
              </div>
              {m.autoApply.stoppedReason && !m.disabled && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Sending is stopped for them: {m.autoApply.stoppedReason}</p>
              )}
              <Group title="Activity, all time">
                <Counts items={[["Submitted", m.activity.submitted], ["Needs their answers", m.activity.needsAnswers], ["Didn't go through", m.activity.failed], ["Skipped", m.activity.skipped]]} />
                <p className="hint" suppressHydrationWarning>
                  {m.activity.lastAt ? `Last attempt ${timeAgo(m.activity.lastAt)}.` : "The agent hasn't tried an application for them yet."}
                </p>
              </Group>
              <Group title="Applications">
                <Counts items={[["Applied", m.applications.applied], ["Interviewing", m.applications.interviewing], ["Offers", m.applications.offer], ["Rejected", m.applications.rejected], ["Saved", m.applications.saved]]} />
              </Group>
              <Group title="Job matching">
                <Counts items={[["Jobs reviewed", m.fits.reviewed], ["Strong fits", m.fits.strong], ["Good fits", m.fits.good]]} />
              </Group>
              <Group title={`AI usage, last ${days} days`}>
                {m.usage.lines.length ? (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                          <th className="px-3 py-2 font-medium">Used for</th>
                          <th className="px-3 py-2 text-right font-medium">Calls</th>
                          <th className="px-3 py-2 text-right font-medium">Tokens in</th>
                          <th className="px-3 py-2 text-right font-medium">Tokens out</th>
                          <th className="px-3 py-2 text-right font-medium">Cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {m.usage.lines.map((l) => (
                          <tr key={l.kind} className="border-b border-slate-100 last:border-0">
                            <td className="px-3 py-2 text-slate-950">{l.label}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{l.calls}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{compact.format(l.tokensIn)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{compact.format(l.tokensOut)}</td>
                            <td className="px-3 py-2 text-right font-medium tabular-nums text-slate-950">{usd(l.costUsd)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">No AI calls recorded for them yet.</p>
                )}
                <p className="hint">
                  Browser: {plural(m.usage.browserSessions, "form")} opened, {plural(m.usage.browserMinutes, "minute")} of browser time.
                </p>
              </Group>
              <p className="text-xs text-slate-500" suppressHydrationWarning>
                Joined {timeAgo(m.joinedAt)}{m.lastSignIn ? ` · last signed in ${timeAgo(m.lastSignIn)}` : ""}
              </p>
            </>
          ) : (
            <p className="text-sm text-slate-600" suppressHydrationWarning>
              Invited {timeAgo(m.addedAt)}. They can create an account with this email address and the invite code.
            </p>
          )}

          {!m.isAdmin && (
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-4">
              {m.disabled ? (
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => send({ action: "update", disabled: false }, "The account is back on.")}>Turn account back on</button>
              ) : (
                <button type="button" className="btn-secondary text-rose-700" disabled={busy} onClick={() => send({ action: "update", disabled: true }, "The account is turned off.")}>
                  {m.joinedAt ? "Turn account off" : "Block this invite"}
                </button>
              )}
              {!m.joinedAt && (
                <button type="button" className="btn-ghost" disabled={busy} onClick={() => send({ action: "remove" }, "Removed.")}>Remove from the list</button>
              )}
              <p className="text-xs text-slate-500">
                {m.disabled
                  ? "They can't sign in and LeoPad sends nothing for them. Their data is kept."
                  : m.joinedAt
                    ? "Turning it off signs them out everywhere and stops their applications. Their data is kept."
                    : "Blocking keeps the email on the list but stops it being used to sign up."}
              </p>
            </div>
          )}
          {message && <p className={`text-sm ${message.ok ? "text-emerald-700" : "text-rose-600"}`}>{message.text}</p>}
        </div>
      )}
    </li>
  );
}

/** Settings, Admin: the access list, each person's limit, and what LeoPad has done and spent for them. */
export function AdminPanel({ view, days }: { view: AdminView; days: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [limit, setLimit] = useState("10");
  const members = view.members;
  const joined = members.filter((m) => m.joinedAt);
  const waiting = members.length - joined.length;
  const sum = (pick: (m: MemberView) => number) => members.reduce((total, m) => total + pick(m), 0);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError(null);
    const result = await postJson("/api/admin/members", { action: "add", email: data.get("email"), fullName: data.get("fullName"), dailyLimit: Number(limit) });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    form.reset();
    router.refresh();
  }

  return (
    <section className="py-7 first:pt-0">
      <h3 className="font-display text-xl">People</h3>
      <p className="mt-1 max-w-2xl text-sm text-slate-500">
        LeoPad is invite-only. A person can create an account only with an email address on this list and the invite code, which you share with them yourself.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-4">
        <Tile label="People" value={members.length} note={waiting ? `${waiting} not signed up yet` : "All signed up"} />
        <Tile label="Sent today" value={sum((m) => m.activity.sentToday)} note={`of ${sum((m) => (m.joinedAt && !m.disabled && m.autoApply.enabled ? m.dailyLimit : 0))} allowed`} />
        <Tile label="Sent in 7 days" value={sum((m) => m.activity.sent7d)} />
        <Tile label={`AI cost, ${days} days`} value={usd(sum((m) => m.usage.costUsd) + view.otherCostUsd)} note={`${usd(sum((m) => m.usage.costToday))} today`} />
      </div>

      <form onSubmit={add} className="card mt-5 p-4">
        <h4 className="text-sm font-medium text-slate-950">Add a person</h4>
        <div className="mt-3 grid gap-4 sm:grid-cols-[1fr_1fr_10rem_auto] sm:items-end">
          <div>
            <label className="label" htmlFor="member-email">Email</label>
            <input id="member-email" name="email" type="email" required maxLength={254} className="input" placeholder="name@example.com" />
          </div>
          <div>
            <label className="label" htmlFor="member-name">Full name</label>
            <input id="member-name" name="fullName" required maxLength={100} className="input" />
          </div>
          <div>
            <label className="label" htmlFor="member-limit">Applications per day</label>
            <input id="member-limit" type="number" min={1} max={25} required className="input" value={limit} onChange={(e) => setLimit(e.target.value)} />
          </div>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Adding…" : "Add"}</button>
        </div>
        {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
      </form>

      <ul className="card mt-5 divide-y divide-slate-100 overflow-hidden">
        {members.map((m) => <Person key={m.email} member={m} days={days} />)}
      </ul>
      <p className="hint mt-3">AI cost is what OpenRouter charged for each person&apos;s calls, counted from the day this page was added. Browser time is billed separately by Browserbase.</p>
    </section>
  );
}
