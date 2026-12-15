import { requireUser } from "@/lib/core/auth";
import { listAttempts } from "@/lib/apply/attempts";
import { ApplyActivity } from "@/components/ApplyActivity";

export default async function ActivityPage() {
  const user = await requireUser();
  const attempts = await listAttempts(user.id);
  return attempts.length ? (
    <ApplyActivity attempts={attempts} />
  ) : (
    <div className="rounded-2xl bg-slate-50 px-6 py-12 text-center">
      <p className="font-display text-xl">Nothing yet</p>
      <p className="mt-1 text-sm text-slate-500">Turn on the LeoPad agent and everything it tries shows up here.</p>
    </div>
  );
}
