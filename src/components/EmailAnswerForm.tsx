"use client";

import { useState } from "react";
import { postJson } from "@/lib/core/client";
import { Field } from "./QuestionCards";

interface Question {
  id: string;
  label: string;
  options: string[];
  answer: string | null;
}

export function EmailAnswerForm({ token, questions }: { token: string; questions: Question[] }) {
  const [values, setValues] = useState(questions.map((q) => q.answer ?? ""));
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const filled = values.filter((v, i) => v.trim() && v !== (questions[i].answer ?? "")).length;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    const answers = questions.map((q, i) => ({ id: q.id, answer: values[i] })).filter((a, i) => a.answer.trim() && a.answer !== (questions[i].answer ?? ""));
    const result = await postJson<{ saved: number }>(`/api/answer/${token}`, { answers });
    setSaving(false);
    if (!result.ok) return setState({ ok: false, text: result.error });
    const left = values.filter((v) => !v.trim()).length;
    setState({
      ok: true,
      text: `Saved ${result.data.saved} ${result.data.saved === 1 ? "answer" : "answers"}.` +
        (left ? ` ${left} still open; LeoPad will ask again.` : " LeoPad retries the application on its next run. You can close this page."),
    });
  }

  return (
    <form onSubmit={submit} className="card space-y-4 p-5">
      {questions.map((q, i) => (
        <Field
          key={q.id}
          item={{ target: { id: q.id }, label: `${i + 1}. ${q.label}`, options: q.options, answer: q.answer ?? "" }}
          value={values[i]}
          onChange={(v) => {
            setValues((prev) => prev.map((x, j) => (j === i ? v : x)));
            setState(null);
          }}
        />
      ))}
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <p className={`text-sm ${state ? (state.ok ? "text-emerald-700" : "text-rose-600") : "text-slate-500"}`}>
          {state?.text ?? "Answers are saved for every company that asks the same question."}
        </p>
        <button type="submit" className="btn-primary shrink-0 px-5" disabled={saving || filled === 0}>
          {saving ? "Saving…" : "Submit answers"}
        </button>
      </div>
    </form>
  );
}
