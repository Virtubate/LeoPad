"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { AgentStatus } from "@/lib/agent/status";
import { postJson, safeUrl } from "@/lib/core/client";
import { CompanyAvatar } from "./CompanyAvatar";
import { CompanyQuestionCard, CountBadge } from "./QuestionCards";
import { ArrowRight, ArrowUp, Check, X } from "lucide-react";

function Heading({ children, href }: { children: ReactNode; href?: string }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h3 className="eyebrow">{children}</h3>
      {href && <Link href={href} className="text-slate-400 hover:text-slate-900" aria-label="Open"><ArrowRight className="h-4 w-4" /></Link>}
    </div>
  );
}

function Switch({ on, disabled, onChange }: { on: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Apply on my own"
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-10 shrink-0 rounded-full transition ${on ? "bg-slate-950" : "bg-slate-300"} disabled:opacity-50`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

/** Tomorrow at 8:00 in the browser's time zone. */
function tomorrowMorning(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(8, 0, 0, 0);
  return d.toISOString();
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });

export function AgentPanel({ status }: { status: AgentStatus }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function act(key: string, url: string, body: unknown, ok?: (data: Record<string, unknown>) => string) {
    setBusy(key);
    setNote(null);
    const result = await postJson<Record<string, unknown>>(url, body);
    setBusy(null);
    if (!result.ok) return setNote({ ok: false, text: result.error });
    if (ok) setNote({ ok: true, text: ok(result.data) });
    router.refresh();
  }

  // The daily limit counts the user's own calendar day, so the server needs to know their time zone.
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone && zone !== status.timeZone) void postJson("/api/apply/settings", { timeZone: zone }).then((r) => r.ok && router.refresh());
  }, [status.timeZone, router]);

  const settings = { enabled: status.enabled, dailyLimit: status.dailyLimit, minVerdict: status.minVerdict };
  const doneToday = status.sentToday >= status.dailyLimit;
  const saveSettings = (patch: Partial<typeof settings>) => act("settings", "/api/apply/settings", { ...settings, ...patch });
  const paused = status.enabled && status.pausedUntil;
  const halted = status.enabled && Boolean(status.haltedReason);
  const stopped = status.enabled && !halted && !paused && !doneToday ? status.stoppedReason : null;

  return (
    <aside className="sticky top-0 hidden h-screen w-72 shrink-0 flex-col border-l border-slate-200 bg-slate-50/70 xl:flex print:hidden">
      <div className="flex-1 space-y-7 overflow-y-auto p-5">
        <div>
          <div className="flex items-center justify-between gap-3">
            <p className="font-semibold">LeoPad agent</p>
            <Switch on={status.enabled} disabled={busy !== null} onChange={(enabled) => saveSettings({ enabled })} />
          </div>
          <p className="mt-1.5 flex items-center gap-1.5 text-sm text-slate-600">
            <span className={`h-2 w-2 rounded-full ${halted || paused || stopped ? "bg-amber-400" : status.enabled ? "bg-emerald-500" : "bg-slate-300"}`} />
            {halted ? `Checking itself · ${status.sentToday} of ${status.dailyLimit} today` : paused ? `Paused until ${when(status.pausedUntil!)}` : status.enabled ? `${doneToday ? "Done for today" : stopped ? "Stopped" : "Applying"} · ${status.sentToday} of ${status.dailyLimit} today` : "Off. I only apply when you ask."}
          </p>
          {stopped && <p className="mt-1.5 rounded-lg bg-amber-50 px-2.5 py-2 text-xs text-amber-900">{stopped}</p>}

          {status.enabled && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {paused ? (
                <button type="button" className="pill" disabled={busy !== null} onClick={() => act("pause", "/api/apply/pause", { until: null })}>Resume</button>
              ) : (
                <button type="button" className="pill" disabled={busy !== null} onClick={() => act("pause", "/api/apply/pause", { until: tomorrowMorning() })}>Pause until tomorrow</button>
              )}
              <button
                type="button"
                className="pill"
                disabled={busy !== null || halted || !status.upNext.length}
                onClick={() => act("send", "/api/apply/top", { count: 1 }, (d) => `Applying to ${(d.started as string[])[0]}. It shows in Activity in about a minute.`)}
              >
                {busy === "send" ? "Starting…" : "Send next now"}
              </button>
            </div>
          )}

          <div className="mt-3 grid grid-cols-2 gap-2">
            {status.limitLocked ? (
              <p className="input bg-slate-50 py-1.5 text-xs text-slate-600" title="Set by your LeoPad admin">{status.dailyLimit} a day</p>
            ) : (
              <select className="input py-1.5 text-xs" aria-label="Applications per day" value={status.dailyLimit} disabled={busy !== null} onChange={(e) => saveSettings({ dailyLimit: Number(e.target.value) })}>
                {[1, 3, 5, 10, 15, 20, 25].map((n) => <option key={n} value={n}>{n} a day</option>)}
              </select>
            )}
            <select className="input py-1.5 text-xs" aria-label="Which fits" value={status.minVerdict} disabled={busy !== null} onChange={(e) => saveSettings({ minVerdict: e.target.value === "strong" ? "strong" : "good" })}>
              <option value="good">Good fits</option>
              <option value="strong">Strong only</option>
            </select>
          </div>
          {note && <p className={`mt-2 text-xs ${note.ok ? "text-slate-600" : "text-rose-600"}`}>{note.text}</p>}
        </div>

        {status.waiting.length > 0 && <Waiting waiting={status.waiting} total={status.questionsWaiting} />}

        <section>
          <Heading>Up next</Heading>
          {status.upNext.length ? (
            <ul className="space-y-2.5">
              {status.upNext.map((j) => (
                <li key={j.jobKey} className="group flex items-center gap-3">
                  <CompanyAvatar name={j.company} size="h-8 w-8" />
                  <div className="min-w-0 flex-1">
                    <a href={safeUrl(j.url)} target="_blank" rel="noopener noreferrer" title="View the job posting" className="block truncate text-sm font-medium text-slate-900 hover:underline">{j.title}</a>
                    <p className="truncate text-xs text-slate-500">{j.company} · {j.verdict === "strong" ? "Strong fit" : "Good fit"}</p>
                  </div>
                  <button
                    type="button"
                    title="Don't apply to this one"
                    aria-label={`Skip ${j.title} at ${j.company}`}
                    disabled={busy !== null}
                    onClick={() => act(`skip-${j.jobKey}`, "/api/applications", { jobKey: j.jobKey, status: "skipped" })}
                    className="text-slate-300 opacity-0 transition hover:text-slate-900 group-hover:opacity-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-400">No reviewed fits waiting. New ones appear as the AI reads your matches.</p>
          )}
        </section>

        <section>
          <Heading href="/applications">Applied</Heading>
          {status.recent.length ? (
            <div className="flex flex-wrap gap-1.5">
              {status.recent.map((r, i) => <CompanyAvatar key={i} name={r.company} />)}
            </div>
          ) : (
            <p className="text-sm text-slate-400">Nothing yet.</p>
          )}
        </section>
      </div>
      <AskBox />
    </aside>
  );
}

function Waiting({ waiting, total }: { waiting: AgentStatus["waiting"]; total: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const job = waiting.find((w) => (w.jobKey ?? "other") === open);
  return (
    <section>
      <Heading href="/settings?s=answers">Awaiting your response · {total}</Heading>
      <div className="flex flex-wrap gap-3 pt-1.5">
        {waiting.map((w) => {
          const id = w.jobKey ?? "other";
          return (
            <button
              key={id}
              type="button"
              title={`${w.company}: ${w.questions.length} ${w.questions.length === 1 ? "question" : "questions"}`}
              aria-label={`${w.company}, ${w.questions.length} questions`}
              aria-expanded={open === id}
              onClick={() => setOpen(open === id ? null : id)}
              className={`relative rounded-lg transition ${open === id ? "ring-2 ring-slate-950 ring-offset-2 ring-offset-slate-50" : "hover:opacity-80"}`}
            >
              <CompanyAvatar name={w.company} size="h-10 w-10" />
              <CountBadge n={w.questions.length} />
            </button>
          );
        })}
      </div>
      {job ? (
        <div className="mt-3">
          <CompanyQuestionCard key={open} job={job} compact />
        </div>
      ) : (
        <p className="mt-2 text-xs text-slate-500">Tap a company to answer. LeoPad continues that application once you save.</p>
      )}
    </section>
  );
}

function AskBox() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<{ ok: boolean; reply: string; done: string[] } | null>(null);

  async function send() {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    const localTime = new Date().toString();
    const result = await postJson<{ reply: string; done: string[] }>("/api/agent/ask", { message, localTime });
    setBusy(false);
    if (!result.ok) return setLast({ ok: false, reply: result.error, done: [] });
    setText("");
    setLast({ ok: true, reply: result.data.reply, done: result.data.done });
    if (result.data.done.length) router.refresh();
  }

  return (
    <div className="border-t border-slate-200 bg-white p-4">
      {last && (
        <div className={`mb-3 rounded-xl px-3 py-2 text-sm ${last.ok ? "bg-slate-100 text-slate-800" : "bg-rose-50 text-rose-700"}`}>
          {last.reply && <p>{last.reply}</p>}
          {last.done.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-xs text-slate-500">
              {last.done.map((d, i) => <li key={i} className="flex items-start gap-1.5"><Check className="mt-0.5 h-3 w-3 shrink-0" strokeWidth={2.5} />{d}</li>)}
            </ul>
          )}
        </div>
      )}
      <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 focus-within:border-slate-400">
        <textarea
          rows={1}
          className="max-h-28 min-h-6 flex-1 resize-none bg-transparent text-sm outline-none placeholder:text-slate-400"
          placeholder="Ask LeoPad anything"
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button type="button" onClick={send} disabled={busy || !text.trim()} aria-label="Send" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-950 text-white disabled:bg-slate-300">
          {busy ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <ArrowUp className="h-4 w-4" strokeWidth={2.2} />}
        </button>
      </div>
    </div>
  );
}
