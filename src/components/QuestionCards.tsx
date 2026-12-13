"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/client";
import { ChevronRight } from "lucide-react";

export interface Question {
  id: string;
  label: string;
  options: string[];
  answer: string | null;
  company: string | null;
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

const named = (label: string, company: string | null) => label.replaceAll("[Company]", company ?? "the company");

/**
 * "company": questions forms asked, open ones in one card per company, then the saved answers.
 * "bank": questions other forms often ask, to answer ahead.
 */
export function QuestionCards({ questions, bank, part }: { questions: Question[]; bank: BankQuestion[]; part: "company" | "bank" }) {
  const open = questions.filter((q) => q.answer === null);
  const answered = questions.filter((q) => q.answer !== null);
  const byCompany = new Map<string, Question[]>();
  for (const q of open) byCompany.set(q.company ?? "Other", [...(byCompany.get(q.company ?? "Other") ?? []), q]);
  const toItem = (q: Question): Item => ({ target: { id: q.id }, label: named(q.label, q.company), options: q.options, answer: q.answer ?? "" });

  if (part === "bank") {
    return bank.length > 0 ? (
      <AnswerCard
        title="Questions forms often ask"
        subtitle={`${bank.length} questions other forms have asked. Answer ahead so no job waits.`}
        items={bank.map((b) => ({
          target: { key: b.key },
          label: named(b.label, null),
          options: b.options,
          answer: "",
          note: b.timesAsked > 1 ? `Asked ${b.timesAsked} times` : undefined,
        }))}
        collapsible
      />
    ) : null;
  }

  return (
    <div className="space-y-6">
      {byCompany.size === 0 && answered.length === 0 && (
        <p className="rounded-2xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
          No company questions yet. When a form asks something your profile doesn&apos;t cover, it shows up here.
        </p>
      )}
      {byCompany.size > 0 && (
        <div>
          <h3 className="font-display text-xl">Waiting on you</h3>
          <p className="mt-1 text-sm text-slate-500">
            These applications are on hold until you answer. Each answer is saved and reused for any company that asks the
            same or a very similar question.
          </p>
          <div className="mt-3 grid items-start gap-4 lg:grid-cols-2">
            {[...byCompany].map(([company, qs]) => (
              <AnswerCard key={company} title={company} subtitle={`${qs.length} open`} items={qs.map(toItem)} highlight />
            ))}
          </div>
        </div>
      )}
      {answered.length > 0 && (
        <div>
          <h3 className="font-display text-xl">Saved answers</h3>
          <p className="mt-1 mb-3 text-sm text-slate-500">Reused automatically on every form that asks the same or a very similar question.</p>
          <AnswerCard title="Your answers" subtitle={`${answered.length} saved`} items={answered.map(toItem)} collapsible />
        </div>
      )}
    </div>
  );
}

function AnswerCard({
  title,
  subtitle,
  items,
  highlight = false,
  collapsible = false,
}: {
  title: string;
  subtitle: string;
  items: Item[];
  highlight?: boolean;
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
    <section className={`card p-4 ${highlight ? "border-amber-200" : ""}`}>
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

export function Field({ item, value, onChange }: { item: Item; value: string; onChange: (v: string) => void }) {
  const short = item.options.length > 0 && item.options.length <= 3 && item.options.every((o) => o.length <= 24);
  return (
    <div>
      <p className="text-sm text-slate-800" title={item.label}>
        {item.label}
        {item.note && <span className="ml-2 text-xs text-slate-400">{item.note}</span>}
      </p>
      {short ? (
        <div className="mt-1 flex flex-wrap gap-1.5">
          {item.options.map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => onChange(value === o ? "" : o)}
              className={`rounded-md border px-3 py-1 text-sm ${value === o ? "border-slate-900 bg-slate-100 text-slate-900" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
            >
              {o}
            </button>
          ))}
        </div>
      ) : item.options.length > 0 ? (
        <select className="input mt-1 py-1.5 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose an answer</option>
          {item.options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : (
        <input className="input mt-1 py-1.5 text-sm" value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}
