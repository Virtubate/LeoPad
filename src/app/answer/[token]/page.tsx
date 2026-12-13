import type { Metadata } from "next";
import Link from "next/link";
import { digestForToken } from "@/lib/answer-links";
import { EmailAnswerForm } from "@/components/EmailAnswerForm";

export const metadata: Metadata = { title: "Answer questions · LeoPad", robots: { index: false, follow: false } };

/** Opened from a questions email; the signed link is the only access, and viewing changes nothing. */
export default async function AnswerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const form = await digestForToken(token);
  if (!form) {
    return (
      <div className="mx-auto max-w-xl card p-6 text-center">
        <h1 className="text-lg font-semibold">This link has expired</h1>
        <p className="mt-2 text-sm text-slate-600">
          Answer the questions on the <Link href="/application-profile" className="text-indigo-700 underline">Answers page</Link> instead.
        </p>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">
          {form.job ? `${form.job.company} · ${form.job.title}` : "Questions from an application"}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          The application form asks {form.questions.length === 1 ? "a question" : `${form.questions.length} questions`} your saved
          answers don&apos;t cover. Answer below and press Submit.
        </p>
      </div>
      <EmailAnswerForm token={token} questions={form.questions} />
    </div>
  );
}
