"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/client";
import { ChevronRight } from "lucide-react";
import { fillCompany, groupByJob, type WaitingJob } from "@/lib/question-groups";
import { CompanyAvatar } from "./CompanyAvatar";

export interface Question {
  id: string;
  label: string;
  options: string[];
  answer: string | null;
  jobKey: string | null;
  company: string | null;
  title: string | null;
}

export interface BankQuestion {
  key: string;
  label: string;
  options: string[];
  timesAsked: number;
}

export interface Item {
  target: { id: string } | { key: string };
  label: string;
  options: string[];
  answer: string;
  note?: string;
}

/**
 * "company": one card per application on hold, then the saved answers.
 * "bank": questions other forms often ask, to answer ahead.
 */
export function QuestionCards({ questions, bank, part }: { questions: Question[]; bank: BankQuestion[]; part: "company" | "bank" }) {
  const waiting = groupByJob(questions.filter((q) => q.answer === null));
  const answered = questions.filter((q) => q.answer !== null);

  if (part === "bank") {
    return bank.length > 0 ? (
      <AnswerCard
        title="Questions forms often ask"
        subtitle={`${bank.length} questions other forms have asked. Answer ahead so no job waits.`}
        items={bank.map((b) => ({
          target: { key: b.key },
          label: fillCompany(b.label, null),
          options: b.options,
          answer: "",
          note: b.timesAsked > 1 ? `Asked ${b.timesAsked} times` : undefined,
        }))}
        collapsible
      />
    ) : null;
  }

  return (
    <div className="space-y-8">
      {waiting.length === 0 && answered.length === 0 && (
        <p className="rounded-2xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
          No company questions yet. When a form asks something your profile doesn&apos;t cover, it shows up here.
        </p>
      )}
      {waiting.length > 0 && (
        <div>
          <h3 className="font-display text-xl">Awaiting your response</h3>
          <p className="mt-1 text-sm text-slate-500">
            These applications are on hold. Answer a company&apos;s questions and LeoPad continues that application. Every answer is
            also saved for any company that asks the same or a very similar question.
          </p>
          <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
            {waiting.map((job) => <CompanyQuestionCard key={job.jobKey ?? "other"} job={job} />)}
          </div>
        </div>
      )}
      {answered.length > 0 && (
        <div>
          <h3 className="font-display text-xl">Saved answers</h3>
          <p className="mt-1 mb-3 text-sm text-slate-500">Reused automatically on every form that asks the same or a very similar question.</p>
          <AnswerCard
            title="Your answers"
            subtitle={`${answered.length} saved`}
            items={answered.map((q) => ({ target: { id: q.id }, label: fillCompany(q.label, q.company), options: q.options, answer: q.answer ?? "", note: q.company ?? undefined }))}
            collapsible
          />
        </div>
      )}
    </div>
  );
}

/** One held application: the company, the job, and the questions its form asked that need the user. */
export function CompanyQuestionCard({ job, compact = false }: { job: WaitingJob; compact?: boolean }) {
  const router = useRouter();
  const [values, setValues] = useState(job.questions.map(() => ""));
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const filled = job.questions.map((q, i) => ({ id: q.id, answer: values[i].trim() })).filter((a) => a.answer);
  const all = filled.length === job.questions.length;

  async function save() {
    setSaving(true);
    setNote(null);
    const result = await postJson<{ note: string }>("/api/application-questions", { answers: filled, ...(job.jobKey && { resumeJobKey: job.jobKey }) });
    setSaving(false);
    setNote(result.ok ? { ok: true, text: result.data.note } : { ok: false, text: result.error });
    if (result.ok) router.refresh();
  }

  return (
    <section data-company-card className={`card ${compact ? "p-3.5" : "p-5"}`}>
      <header className="flex items-start gap-3">
        <span className="relative">
          <CompanyAvatar name={job.company} size={compact ? "h-9 w-9" : "h-11 w-11"} />
          <CountBadge n={job.questions.length} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-900">{job.company}</p>
          {job.title && <p className="truncate text-sm text-slate-500">{job.title}</p>}
        </div>
        {!compact && <span className="chip shrink-0 bg-amber-50 text-amber-800">On hold</span>}
      </header>
      <div className={`${compact ? "mt-3 space-y-3" : "mt-4 space-y-4"} border-t border-slate-100 pt-4`}>
        {job.questions.map((q, i) => (
          <Field
            key={q.id}
            compact={compact}
            item={{ target: { id: q.id }, label: fillCompany(q.label, q.company), options: q.options, answer: "" }}
            value={values[i]}
            onChange={(v) => {
              setValues((prev) => prev.map((x, j) => (j === i ? v : x)));
              setNote(null);
            }}
          />
        ))}
      </div>
      <footer className={`mt-4 flex items-center gap-3 ${compact ? "flex-col items-stretch" : "justify-between"}`}>
        <p className={`text-xs ${note ? (note.ok ? "text-emerald-700" : "text-rose-600") : "text-slate-500"}`}>
          {note?.text ?? (all ? "LeoPad continues this application when you save." : `${filled.length} of ${job.questions.length} answered`)}
        </p>
        <button type="button" className={`btn-primary shrink-0 ${compact ? "py-1.5 text-xs" : ""}`} disabled={saving || !filled.length} onClick={save}>
          {saving ? "Saving…" : all ? "Save and continue" : "Save"}
        </button>
      </footer>
    </section>
  );
}

/** The number of open questions, pinned to the top right of a company logo. */
export function CountBadge({ n }: { n: number }) {
  return (
    <span className="absolute -top-1.5 -right-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-amber-500 px-1 text-[10px] font-semibold text-white ring-2 ring-white">
      {n}
    </span>
  );
}

function AnswerCard({
  title,
  subtitle,
  items,
  collapsible = false,
}: {
  title: string;
  subtitle: string;
  items: Item[];
  collapsible?: boolean;
}) {
  const router = useRouter();
  const [values, setValues] = useState(items.map((i) => i.answer));
  const [expanded, setExpanded] = useState(!collapsible);
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = items
    .map((item, i) => ({ ...item.target, answer: values[i].trim() }))
    .filter((a, i) => a.answer !== items[i].answer && (a.answer || "id" in a));

  async function save() {
    setState({ ok: true, text: "Saving…" });
    const result = await postJson("/api/application-questions", { answers: changed });
    setState(result.ok ? { ok: true, text: "Saved" } : { ok: false, text: result.error });
    if (result.ok) router.refresh();
  }

  return (
    <section className="card p-5">
      <header className="flex items-start justify-between gap-3">
        <button
          type="button"
          className={`text-left ${collapsible ? "cursor-pointer" : "cursor-default"}`}
          onClick={() => collapsible && setExpanded((e) => !e)}
        >
          <h3 className="font-semibold">
            {collapsible && <span className="mr-1 inline-block w-3 text-slate-400"><ChevronRight className={`inline h-3.5 w-3.5 transition ${expanded ? "rotate-90" : ""}`} /></span>}
            {title}
          </h3>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </button>
        {expanded && (
          <div className="flex shrink-0 items-center gap-2">
            {state && <span className={`text-xs ${state.ok ? "text-slate-500" : "text-rose-600"}`}>{state.text}</span>}
            <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={!changed.length} onClick={save}>
              Save{changed.length > 1 ? ` ${changed.length}` : ""}
            </button>
          </div>
        )}
      </header>
      {expanded && (
        <div className="mt-3 max-h-[32rem] space-y-3 overflow-y-auto pr-1">
          {items.map((item, i) => (
            <Field key={"id" in item.target ? item.target.id : item.target.key} item={item} value={values[i]} onChange={(v) => {
              setValues((prev) => prev.map((x, j) => (j === i ? v : x)));
              setState(null);
            }} />
          ))}
        </div>
      )}
    </section>
  );
}

export function Field({ item, value, onChange, compact = false }: { item: Item; value: string; onChange: (v: string) => void; compact?: boolean }) {
  const short = item.options.length > 0 && item.options.length <= 4 && item.options.every((o) => o.length <= 28);
  const size = compact ? "py-1 text-xs" : "py-1.5 text-sm";
  return (
    <div>
      <p className={`${compact ? "text-xs" : "text-sm"} font-medium leading-snug text-slate-800`} title={item.label}>
        {item.label}
        {item.note && <span className="ml-2 font-normal text-slate-400">{item.note}</span>}
      </p>
      {short ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {item.options.map((o) => (
            <button key={o} type="button" onClick={() => onChange(value === o ? "" : o)} className={`${value === o ? "pill-active" : "pill"} ${size}`}>
              {o}
            </button>
          ))}
        </div>
      ) : item.options.length > 0 ? (
        <select className={`input mt-2 ${size}`} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose an answer</option>
          {item.options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : (
        <input className={`input mt-2 ${size}`} value={value} placeholder="Your answer" onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}
