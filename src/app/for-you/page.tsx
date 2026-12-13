import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { listAttempts } from "@/lib/autoapply/store";
import { ApplyActivity } from "@/components/ApplyActivity";

export default async function ForYouPage() {
  const user = await requireUser();
  const attempts = await listAttempts(user.id);
  return (
    <div className="space-y-6">
      <p className="text-slate-600">
        What the agent did for you: every application it filled in, with the form, resume and cover letter it sent.{" "}
        <Link href="/application-profile" className="font-medium text-slate-900 underline-offset-2 hover:underline">Answers & auto-apply settings</Link>
      </p>
      {attempts.length ? (
        <ApplyActivity attempts={attempts} />
      ) : (
        <div className="card p-10 text-center text-slate-500">Nothing yet. Turn on auto-apply and the agent&apos;s work shows up here.</div>
      )}
    </div>
  );
}
