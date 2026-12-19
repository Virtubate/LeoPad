"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { Backlog, BacklogItem } from "@/lib/apply/backlog";
import { postJson, safeUrl } from "@/lib/core/client";
import { ExternalLink } from "lucide-react";
import { CompanyAvatar } from "./CompanyAvatar";

const SITE: Record<string, string> = { greenhouse: "Greenhouse", ashby: "Ashby", lever: "Lever" };
const VERDICT: Record<string, string> = {
  strong: "bg-emerald-50 text-emerald-700",
  good: "bg-sky-50 text-sky-700",
};

function dayLabel(day: number): string {
  if (day === 0) return "Today";
  if (day === 1) return "Tomorrow";
  const date = new Date(Date.now() + day * 86_400_000);
  return date.toLocaleDateString("en-US", day < 7 ? { weekday: "long" } : { month: "short", day: "numeric" });
}

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric" });

function Section({ title, count, note, children }: { title: string; count: number; note: ReactNode; children: ReactNode }) {
  return (
    <section className="card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-semibold">
          {title} <span className="ml-1 text-sm font-normal text-slate-400">{count}</span>
        </h2>
      </div>
      <p className="mt-1 text-sm text-slate-600">{note}</p>
      {count > 0 && <ul className="mt-3 divide-y divide-slate-100">{children}</ul>}
    </section>
  );
}

function Row({ item, left, right, detail }: { item: BacklogItem; left?: ReactNode; right?: ReactNode; detail?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      {left}
      <CompanyAvatar name={item.company} />
      <div className="min-w-0 flex-1">
        <a href={safeUrl(item.postingUrl)} target="_blank" rel="noopener noreferrer" title="View the job posting" className="group flex items-center gap-1.5 font-medium text-slate-900 hover:underline">
          <span className="truncate">{item.title}</span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-slate-900" />
        </a>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
          <span>{item.company}</span>
          <span>·</span>
          <span>{SITE[item.source] ?? item.source}</span>
          <span className={`rounded px-1.5 py-0.5 font-medium capitalize ${VERDICT[item.verdict] ?? "bg-slate-100 text-slate-600"}`}>{item.verdict} fit</span>
          <a href={safeUrl(item.postingUrl)} target="_blank" rel="noopener noreferrer" className="font-medium text-slate-700 underline-offset-2 hover:text-slate-950 hover:underline">View posting</a>
        </div>
        {detail && <div className="mt-1 text-xs text-slate-600">{detail}</div>}
      </div>
      {right && <div className="flex shrink-0 flex-wrap gap-1.5">{right}</div>}
    </li>
  );
}

export function BacklogView({ backlog: b, canApply }: { backlog: Backlog; canApply: boolean }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [removed, setRemoved] = useState<Set<string>>(new Set());

  async function act(key: string, run: () => Promise<string | null>) {
    setBusy(key);
    const note = await run();
    setBusy(null);
    if (note) setMessage(note);
    router.refresh();
  }

  const applyNow = (item: BacklogItem) => {
    const past = item.companyLimit === "cap"
      ? `Auto-apply holds this one because it sends one company ${b.companyCap.count} applications every ${b.companyCap.days} days. ${item.company} may turn another one down. `
      : "";
    if (!window.confirm(`${past}Submit your application to ${item.title} at ${item.company} now? LeoPad fills in the form with your answers and sends it.`)) return;
    setMessage(`Applying to ${item.title} at ${item.company}… this takes about a minute.`);
    return act(item.jobKey, async () => {
      const result = await postJson<{ status: string; reason: string }>("/api/apply/job", { jobKey: item.jobKey, mode: "submit" });
      return result.ok ? `${item.company}: ${result.data.reason}` : result.error;
    });
  };

  const pin = (item: BacklogItem) =>
    act(item.jobKey, async () => {
      const result = await postJson("/api/apply/queue", { jobKey: item.jobKey, pinned: !item.pinned });
      return result.ok ? null : result.error;
    });

  /** Sends a job that is on hold back to the front of Up next, ahead of its wait. */
  const retryNow = (item: BacklogItem) =>
    act(item.jobKey, async () => {
      const result = await postJson("/api/apply/queue", { jobKey: item.jobKey, pinned: true });
      return result.ok ? `Moved ${item.title} at ${item.company} to the top of Up next.` : result.error;
    });

  const setStatus = (item: BacklogItem, status: "skipped" | "applied" | "remove") =>
    act(item.jobKey, async () => {
      const result = await postJson("/api/applications", { jobKey: item.jobKey, status });
      if (!result.ok) return result.error;
      setRemoved((r) => {
        const next = new Set(r);
        if (status === "remove") next.delete(item.jobKey);
        else next.add(item.jobKey);
        return next;
      });
      return status === "skipped" ? `Removed ${item.title} at ${item.company} from the queue.` : status === "applied" ? `Marked ${item.company} as applied.` : "Put it back.";
    });

  const visible = (items: BacklogItem[]) => items.filter((i) => !removed.has(i.jobKey));
  const queue = visible(b.queue);
  const daysOfWork = Math.ceil(queue.length / Math.max(1, b.dailyLimit));
  const lastRemoved = [...b.queue, ...b.manual].find((i) => removed.has(i.jobKey));

  let pace: string;
  if (!b.enabled) pace = "Auto-apply is off, so nothing is sent on its own. Turn it on under Settings, Auto-apply.";
  else if (b.pausedUntil) pace = `Auto-apply is paused until ${when(b.pausedUntil)}.`;
  else pace = `${b.sentToday} of ${b.dailyLimit} sent today. ${queue.length ? `About ${daysOfWork} ${daysOfWork === 1 ? "day" : "days"} of applications queued.` : "Nothing queued."}`;
  const reviews = b.reviews.backlogFull
    ? "Fit reviews are paused because the queue is full; they resume as it empties."
    : b.reviews.reviewedToday >= b.reviews.dailyReviews
      ? `The AI reviewed ${b.reviews.dailyReviews} jobs today, its daily limit. ${b.reviews.unreviewed} top matches wait for tomorrow.`
      : b.reviews.unreviewed
        ? `${b.reviews.unreviewed} top matches are still waiting for a fit review.`
        : "Every top match has been reviewed.";

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-5 text-sm text-slate-600">
        <div className="space-y-1">
          <p className="font-medium text-slate-900">{pace}</p>
          <p>{reviews}</p>
        </div>
        {lastRemoved && (
          <button className="btn-secondary px-3 py-1.5" disabled={busy !== null} onClick={() => setStatus(lastRemoved, "remove")}>
            Undo last
          </button>
        )}
      </div>
      {message && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{message}</p>}

      <Section
        title="Up next"
        count={queue.length}
        note={queue.length ? "Auto-apply sends these in order, best fit first. Pinned jobs go to the front." : "Nothing queued. Good fits show up here as the AI reviews your matches."}
      >
        {queue.map((item, i) => (
          <Row
            key={item.jobKey}
            item={item}
            left={<span className="w-6 text-right text-sm tabular-nums text-slate-400">{i + 1}</span>}
            detail={
              <>
                {item.pinned && <span className="mr-2 font-medium text-slate-900">Pinned</span>}
                {item.day === null ? "Waits until auto-apply is on" : `Expected ${item.day <= 1 ? dayLabel(item.day).toLowerCase() : dayLabel(item.day)}`}
              </>
            }
            right={
              <>
                <button className="btn-secondary px-3 py-1.5" disabled={busy !== null} onClick={() => pin(item)}>
                  {item.pinned ? "Unpin" : "Move to top"}
                </button>
                <button className="btn-secondary px-3 py-1.5" disabled={busy !== null} onClick={() => setStatus(item, "skipped")}>
                  Remove
                </button>
                {canApply && (
                  <button className="btn-primary px-3 py-1.5" disabled={busy !== null} onClick={() => applyNow(item)}>
                    {busy === item.jobKey ? "Applying…" : "Apply now"}
                  </button>
                )}
              </>
            }
          />
        ))}
      </Section>

      <Section
        title="Waiting on you"
        count={b.waiting.length}
        note={
          b.waiting.length ? (
            <>
              These ask questions your answers don&apos;t cover. Answer them and the jobs move back to Up next on their own.{" "}
              <Link href="/settings?s=answers" className="font-medium text-slate-900 underline">
                Answer {b.openQuestions} {b.openQuestions === 1 ? "question" : "questions"}
              </Link>
            </>
          ) : (
            "No job is waiting on your answers."
          )
        }
      >
        {b.questions.length > 0 && (
          <li className="py-3 text-sm text-slate-700">
            <ul className="list-disc space-y-1 pl-5">
              {b.questions.map((q) => (
                <li key={q.label}>
                  {q.label.length > 160 ? `${q.label.slice(0, 160)}…` : q.label}
                  {q.company && <span className="text-slate-400"> · {q.company}</span>}
                </li>
              ))}
            </ul>
          </li>
        )}
        {b.waiting.map((item) => (
          <Row key={item.jobKey} item={item} detail={item.reason} />
        ))}
      </Section>

      <Section
        title="Apply yourself"
        count={visible(b.manual).length}
        note={visible(b.manual).length ? "Good fits LeoPad can't send: the site isn't supported yet, or its form blocked the automated browser." : "Nothing needs a manual application."}
      >
        {visible(b.manual).map((item) => (
          <Row
            key={item.jobKey}
            item={item}
            detail={item.reason}
            right={
              <>
                <button className="btn-secondary px-3 py-1.5" disabled={busy !== null} onClick={() => setStatus(item, "applied")}>
                  Mark applied
                </button>
                <a href={safeUrl(item.url)} target="_blank" rel="noopener noreferrer" className="btn-primary px-3 py-1.5">
                  Apply ↗
                </a>
              </>
            }
          />
        ))}
      </Section>

      <Section
        title="On hold"
        count={b.onHold.length}
        note={
          b.onHold.length
            ? `Tried recently and didn't go through, or waiting on its company: auto-apply sends one company ${b.companyCap.count} applications every ${b.companyCap.days} days, best fits first. LeoPad tries each one again by itself at the time shown. Move to top puts a job at the front of Up next now.`
            : "Nothing on hold."
        }
      >
        {b.onHold.map((item) => (
          <Row
            key={item.jobKey}
            item={item}
            detail={
              <>
                {item.reason}
                {item.retryAt && <span className="text-slate-400"> · {item.companyLimit ? "auto-apply can send again" : "tries again"} {when(item.retryAt)}</span>}
              </>
            }
            right={
              item.companyLimit === "cap" ? (
                // Auto-apply's own limit: the person may still send this one.
                canApply && (
                  <button className="btn-secondary px-3 py-1.5" disabled={busy !== null} onClick={() => applyNow(item)}>
                    {busy === item.jobKey ? "Applying…" : "Apply now"}
                  </button>
                )
              ) : item.companyLimit === "refused" ? null : (
                <button className="btn-secondary px-3 py-1.5" disabled={busy !== null} onClick={() => retryNow(item)}>
                  Move to top
                </button>
              )
            }
          />
        ))}
      </Section>
    </div>
  );
}
