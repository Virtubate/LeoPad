"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { AgentStatus } from "@/lib/agent-status";
import { postJson } from "@/lib/client";
import { CompanyAvatar } from "./CompanyAvatar";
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

  const settings = { enabled: status.enabled, dailyLimit: status.dailyLimit, minVerdict: status.minVerdict };
  const saveSettings = (patch: Partial<typeof settings>) => act("settings", "/api/apply/settings", { ...settings, ...patch });
  const paused = status.enabled && status.pausedUntil;

  return (
    <aside className="sticky top-0 hidden h-screen w-72 shrink-0 flex-col border-l border-slate-200 bg-slate-50/70 xl:flex print:hidden">
      <div className="flex-1 space-y-7 overflow-y-auto p-5">
        <div>
          <div className="flex items-center justify-between gap-3">
            <p className="font-semibold">LeoPad agent</p>
            <Switch on={status.enabled} disabled={busy !== null} onChange={(enabled) => saveSettings({ enabled })} />
          </div>
          <p className="mt-1.5 flex items-center gap-1.5 text-sm text-slate-600">
            <span className={`h-2 w-2 rounded-full ${paused ? "bg-amber-400" : status.enabled ? "bg-emerald-500" : "bg-slate-300"}`} />
            {paused ? `Paused until ${when(status.pausedUntil!)}` : status.enabled ? `Applying · ${status.sentToday} of ${status.dailyLimit} today` : "Off. I only apply when you ask."}
          </p>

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
                disabled={busy !== null || !status.upNext.length}
                onClick={() => act("send", "/api/apply/top", { count: 1 }, (d) => `Applying to ${(d.started as string[])[0]}. It shows in Activity in about a minute.`)}
              >
                {busy === "send" ? "Starting…" : "Send next now"}
              </button>
            </div>
          )}

          <div className="mt-3 grid grid-cols-2 gap-2">
            <select className="input py-1.5 text-xs" aria-label="Applications per day" value={status.dailyLimit} disabled={busy !== null} onChange={(e) => saveSettings({ dailyLimit: Number(e.target.value) })}>
              {[1, 3, 5, 10, 15, 20, 25].map((n) => <option key={n} value={n}>{n} a day</option>)}
            </select>
            <select className="input py-1.5 text-xs" aria-label="Which fits" value={status.minVerdict} disabled={busy !== null} onChange={(e) => saveSettings({ minVerdict: e.target.value === "strong" ? "strong" : "good" })}>
              <option value="good">Good fits</option>
              <option value="strong">Strong only</option>
            </select>
          </div>
          {note && <p className={`mt-2 text-xs ${note.ok ? "text-slate-600" : "text-rose-600"}`}>{note.text}</p>}
        </div>

        {status.questions.length > 0 && (
          <section>
            <Heading href="/settings?s=answers">Needs you · {status.questionsWaiting}</Heading>
            <div className="space-y-2.5">
              {status.questions.map((q) => <QuestionItem key={q.id} q={q} />)}
            </div>
          </section>
        )}

        <section>
          <Heading>Up next</Heading>
          {status.upNext.length ? (
            <ul className="space-y-2.5">
              {status.upNext.map((j) => (
                <li key={j.jobKey} className="group flex items-center gap-3">
                  <CompanyAvatar name={j.company} size="h-8 w-8" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{j.title}</p>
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

function QuestionItem({ q }: { q: AgentStatus["questions"][number] }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const label = q.label.replaceAll("[Company]", q.company ?? "the company");

  async function save() {
    if (!value.trim()) return;
    setSaving(true);
    const result = await postJson("/api/application-questions", { id: q.id, answer: value.trim() });
    setSaving(false);
    if (result.ok) router.refresh();
    else setErr(result.error);
  }

  return (
    <div className="rounded-xl border border-amber-200 bg-white p-3">
      <p className="text-xs text-slate-500">{q.company ?? "A form"} asks</p>
      <p className="mt-0.5 text-sm text-slate-900">{label}</p>
      <div className="mt-2 flex gap-1.5">
        {q.options.length ? (
          <select className="input min-w-0 flex-1 py-1.5 text-xs" value={value} onChange={(e) => setValue(e.target.value)}>
            <option value="">Choose…</option>
            {q.options.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        ) : (
          <input className="input min-w-0 flex-1 py-1.5 text-xs" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} placeholder="Your answer" />
        )}
        <button type="button" className="btn-primary px-3 py-1.5 text-xs" disabled={saving || !value.trim()} onClick={save}>Save</button>
      </div>
      {err && <p className="mt-1 text-xs text-rose-600">{err}</p>}
    </div>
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
