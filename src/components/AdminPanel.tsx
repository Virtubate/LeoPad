"use client";

import { ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import type { AdminView, MemberView } from "@/lib/admin/members";
import { postJson, timeAgo } from "@/lib/core/client";

const usd = (amount: number) => (amount > 0 && amount < 0.01 ? "under $0.01" : `$${amount.toFixed(2)}`);
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Access dates are picked as calendar days in the admin's own time zone: access starts at the
// beginning of the first day and ends at the end of the last.
const pad = (n: number) => String(n).padStart(2, "0");
const dayValue = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayOf = (iso: string | null) => (iso ? dayValue(new Date(iso)) : "");
const startOf = (day: string) => (day ? new Date(`${day}T00:00:00`).toISOString() : null);
const endOf = (day: string) => (day ? new Date(`${day}T23:59:59.999`).toISOString() : null);
const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
/** The day `days` and `months` after `day` (today when empty). */
function later(day: string, days: number, months = 0): string {
  const d = day ? new Date(`${day}T12:00:00`) : new Date();
  d.setMonth(d.getMonth() + months);
  d.setDate(d.getDate() + days);
  return dayValue(d);
}

interface Dates {
  from: string;
  until: string;
}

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

/** The two access dates, with shortcuts for the usual lengths. Empty means no limit on that side. */
function AccessDates({ id, value, onChange }: { id: string; value: Dates; onChange: (next: Dates) => void }) {
  const preset = (label: string, until: () => string) => (
    <button type="button" className="pill py-1 text-xs" onClick={() => onChange({ from: value.from || (until() ? later("", 0) : ""), until: until() })}>
      {label}
    </button>
  );
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor={`${id}-from`}>Access starts</label>
          <input id={`${id}-from`} type="date" className="input" value={value.from} max={value.until || undefined} onChange={(e) => onChange({ ...value, from: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-until`}>Access ends</label>
          <input id={`${id}-until`} type="date" className="input" value={value.until} min={value.from || undefined} onChange={(e) => onChange({ ...value, until: e.target.value })} />
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {preset("7 days", () => later(value.from, 7))}
        {preset("1 month", () => later(value.from, 0, 1))}
        {preset("No end date", () => "")}
        <span className="text-xs text-slate-500">Leave a date empty for no limit on that side. The last day is included.</span>
      </div>
    </div>
  );
}

function status(m: MemberView): { label: string; className: string } {
  if (m.disabled) return { label: "Turned off", className: "bg-rose-50 text-rose-700" };
  if (m.access === "ended") return { label: "Access ended", className: "bg-rose-50 text-rose-700" };
  if (m.access === "not_started") return { label: `Starts ${shortDay(m.accessFrom!)}`, className: "bg-amber-50 text-amber-800" };
  if (!m.joinedAt) return { label: "Invited", className: "bg-amber-50 text-amber-800" };
  if (m.autoApply.enabled) return { label: m.autoApply.pausedUntil ? "Paused" : "Applying", className: "bg-emerald-50 text-emerald-700" };
  return { label: "Auto-apply off", className: "bg-slate-100 text-slate-600" };
}

function Person({ member: m, days, sender, canEmail }: { member: MemberView; days: number; sender: string | null; canEmail: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(m.fullName);
  const [limit, setLimit] = useState(String(m.dailyLimit));
  const [dates, setDates] = useState<Dates>(() => ({ from: dayOf(m.accessFrom), until: dayOf(m.accessUntil) }));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const state = status(m);
  const datesChanged = dates.from !== dayOf(m.accessFrom) || dates.until !== dayOf(m.accessUntil);
  const changed = name.trim() !== m.fullName || (!m.isAdmin && (Number(limit) !== m.dailyLimit || datesChanged));

  async function send(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setMessage(null);
    const result = await postJson("/api/admin/members", { email: m.email, ...body });
    setBusy(false);
    setMessage(result.ok ? { ok: true, text: done } : { ok: false, text: result.error });
    if (result.ok) router.refresh();
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(m.invite!.text);
      setMessage({ ok: true, text: "Invite copied. Paste it into a message to them." });
    } catch {
      setMessage({ ok: false, text: "Couldn't copy. Select the invite text below and copy it." });
    }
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
            <span className={`chip ${state.className}`} suppressHydrationWarning>{state.label}</span>
            {m.accessUntil && m.access === "open" && !m.disabled && (
              <span className="chip bg-slate-100 text-slate-600" suppressHydrationWarning>Until {shortDay(m.accessUntil)}</span>
            )}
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
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
              <div>
                <label className="label" htmlFor={`name-${m.email}`}>Full name</label>
                <input id={`name-${m.email}`} className="input" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor={`limit-${m.email}`}>Applications per day</label>
                <input id={`limit-${m.email}`} type="number" min={1} max={25} className="input" value={limit} disabled={m.isAdmin} onChange={(e) => setLimit(e.target.value)} />
              </div>
            </div>
            {!m.isAdmin && <AccessDates id={`access-${m.email}`} value={dates} onChange={setDates} />}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="btn-primary"
                disabled={busy || !changed}
                onClick={() =>
                  send(
                    {
                      action: "update",
                      fullName: name,
                      ...(!m.isAdmin && { dailyLimit: Number(limit) }),
                      ...(!m.isAdmin && datesChanged && { accessFrom: startOf(dates.from), accessUntil: endOf(dates.until) }),
                    },
                    "Saved.",
                  )
                }
              >
                Save changes
              </button>
              <p className="text-xs text-slate-500">
                {m.isAdmin
                  ? "This is your own account. You set your daily limit in Auto-apply."
                  : "You can change these at any time. They see the daily limit in their Auto-apply settings and can't change it; they can still turn auto-apply on or off and pause it."}
              </p>
            </div>
          </div>

          {m.joinedAt ? (
            <>
              <div className="grid gap-3 sm:grid-cols-4">
                <Tile label="Sent today" value={`${m.activity.sentToday} of ${m.dailyLimit}`} />
                <Tile label="Sent in 7 days" value={m.activity.sent7d} />
                <Tile label={`AI cost, ${days} days`} value={usd(m.usage.costUsd)} note={`${usd(m.usage.costToday)} today`} />
                <Tile label="Waiting on them" value={m.questionsWaiting} note={m.questionsWaiting === 1 ? "question" : "questions"} />
              </div>
              {m.autoApply.stoppedReason && !m.disabled && m.access === "open" && (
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
            <Group title="Invite">
              {m.invite ? (
                <>
                  <p className="text-sm text-slate-700" suppressHydrationWarning>
                    Invite code <span className="rounded-md bg-white px-2 py-1 font-mono text-sm font-medium text-slate-950 ring-1 ring-slate-200">{m.invite.code}</span>
                    <span className="ml-2 text-xs text-slate-500">
                      Works only with {m.email}, once. {m.invite.emailedAt ? `Emailed ${timeAgo(m.invite.emailedAt)}.` : "Not emailed yet."}
                    </span>
                  </p>
                  <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700">{m.invite.text}</pre>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button type="button" className="btn-secondary" disabled={busy} onClick={copyInvite}>Copy invite</button>
                    <button type="button" className="btn-secondary" disabled={busy || !sender || !canEmail} onClick={() => send({ action: "invite" }, `Invite emailed to ${m.email}.`)}>
                      {busy ? "Working…" : m.invite.emailedAt ? "Email it again" : "Email the invite"}
                    </button>
                    <button type="button" className="btn-ghost" disabled={busy} onClick={() => send({ action: "recode" }, "New code made. The old one no longer works.")}>New code</button>
                    {(!sender || !canEmail) && (
                      <span className="text-xs text-slate-500">
                        {canEmail ? "Connect an address under Invite emails to send it from here." : "This test copy doesn't send email."}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-sm text-slate-600">This invite has no personal code yet.</p>
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => send({ action: "recode" }, "Code made.")}>Make a code</button>
                </div>
              )}
            </Group>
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
                    ? "Turning it off signs them out everywhere and stops their applications. Their data is kept. The same happens by itself when their access ends."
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

/** The Gmail account invite emails go out from. */
function InviteSender({ sender, canEmail }: { sender: string | null; canEmail: boolean }) {
  const router = useRouter();
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function run(body: unknown, done: string) {
    setBusy(true);
    setMessage(null);
    const result = await postJson("/api/admin/sender", body);
    setBusy(false);
    setMessage(result.ok ? { ok: true, text: done } : { ok: false, text: result.error });
    if (result.ok) {
      setPassword("");
      router.refresh();
    }
  }

  return (
    <section className="mt-8 space-y-4 border-t border-slate-100 pt-7">
      <h3 className="font-display text-xl">Invite emails</h3>
      <p className="max-w-2xl text-sm text-slate-500">
        The Gmail address LeoPad sends invites from. The people you invite see this address and can reply to it, so pick the one you want them to know.
      </p>
      {!canEmail && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">This is a test copy of LeoPad, which doesn&apos;t send email.</p>}
      {sender ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <p><span className="font-medium">{sender}</span> <span className="text-emerald-700">· connected</span></p>
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => run({ disconnect: true }, "Disconnected.")}>Disconnect</button>
        </div>
      ) : (
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            run({ address, appPassword: password }, "Connected.");
          }}
        >
          <div>
            <label className="label" htmlFor="sender-email">Gmail address</label>
            <input id="sender-email" className="input" type="email" value={address} onChange={(e) => setAddress(e.target.value)} required />
          </div>
          <div>
            <label className="label" htmlFor="sender-password">App password</label>
            <input id="sender-password" className="input" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} required />
            <p className="hint">Turn on 2-Step Verification for this Gmail, then create one at myaccount.google.com/apppasswords. Stored encrypted.</p>
          </div>
          <div className="sm:col-span-2">
            <button className="btn-primary" disabled={busy}>{busy ? "Checking…" : "Connect"}</button>
          </div>
        </form>
      )}
      {message && <p className={`text-sm ${message.ok ? "text-emerald-700" : "text-rose-600"}`}>{message.text}</p>}
    </section>
  );
}

/** Settings, Admin: the access list, each person's limit and access dates, invites, and what LeoPad has done and spent for them. */
export function AdminPanel({ view, days }: { view: AdminView; days: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [limit, setLimit] = useState("10");
  const [dates, setDates] = useState<Dates>({ from: "", until: "" });
  const canSend = Boolean(view.sender) && view.canEmail;
  const [sendEmail, setSendEmail] = useState(true);
  const members = view.members;
  const joined = members.filter((m) => m.joinedAt);
  const waiting = members.length - joined.length;
  const sum = (pick: (m: MemberView) => number) => members.reduce((total, m) => total + pick(m), 0);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setMessage(null);
    const result = await postJson<{ emailed?: boolean; emailProblem?: string }>("/api/admin/members", {
      action: "add",
      email: data.get("email"),
      fullName: data.get("fullName"),
      dailyLimit: Number(limit),
      accessFrom: startOf(dates.from),
      accessUntil: endOf(dates.until),
      sendEmail: canSend && sendEmail,
    });
    setBusy(false);
    if (!result.ok) return setMessage({ ok: false, text: result.error });
    setMessage(
      result.data.emailProblem
        ? { ok: false, text: `Added, but the invite email didn't go out. ${result.data.emailProblem}` }
        : { ok: true, text: result.data.emailed ? "Added, and the invite was emailed." : "Added. Open their line below to copy the invite or email it." },
    );
    form.reset();
    setDates({ from: "", until: "" });
    router.refresh();
  }

  return (
    <section className="py-7 first:pt-0">
      <h3 className="font-display text-xl">People</h3>
      <p className="mt-1 max-w-2xl text-sm text-slate-500">
        LeoPad is invite-only. Each person you add gets their own invite code, which works only with their email address and only once.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-4">
        <Tile label="People" value={members.length} note={waiting ? `${waiting} not signed up yet` : "All signed up"} />
        <Tile label="Sent today" value={sum((m) => m.activity.sentToday)} note={`of ${sum((m) => (m.joinedAt && !m.disabled && m.access === "open" && m.autoApply.enabled ? m.dailyLimit : 0))} allowed`} />
        <Tile label="Sent in 7 days" value={sum((m) => m.activity.sent7d)} />
        <Tile label={`AI cost, ${days} days`} value={usd(sum((m) => m.usage.costUsd) + view.otherCostUsd)} note={`${usd(sum((m) => m.usage.costToday))} today`} />
      </div>

      <form onSubmit={add} className="card mt-5 space-y-4 p-4">
        <h4 className="text-sm font-medium text-slate-950">Add a person</h4>
        <div className="grid gap-4 sm:grid-cols-[1fr_1fr_10rem]">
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
        </div>
        <AccessDates id="member-access" value={dates} onChange={setDates} />
        <div className="flex flex-wrap items-center gap-4">
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Adding…" : "Add"}</button>
          {canSend ? (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" className="h-4 w-4 accent-slate-900" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} />
              Email them the invite from {view.sender}
            </label>
          ) : (
            <p className="text-xs text-slate-500">
              {view.canEmail ? "Connect an address under Invite emails below and LeoPad emails each invite for you. Until then, copy the invite from their line." : "This test copy doesn't send email. Copy the invite from their line."}
            </p>
          )}
        </div>
        {message && <p className={`text-sm ${message.ok ? "text-emerald-700" : "text-rose-600"}`}>{message.text}</p>}
      </form>

      <ul className="card mt-5 divide-y divide-slate-100 overflow-hidden">
        {members.map((m) => <Person key={m.email} member={m} days={days} sender={view.sender} canEmail={view.canEmail} />)}
      </ul>
      <p className="hint mt-3">AI cost is what OpenRouter charged for each person&apos;s calls, counted from the day this page was added. Browser time is billed separately by Browserbase.</p>

      <InviteSender sender={view.sender} canEmail={view.canEmail} />
    </section>
  );
}
