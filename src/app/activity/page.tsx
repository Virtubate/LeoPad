import { requireUser } from "@/lib/core/auth";
import { listAttempts } from "@/lib/apply/attempts";
import { ApplyActivity } from "@/components/ApplyActivity";

export default async function ActivityPage() {
  const user = await requireUser();
  const attempts = await listAttempts(user.id);
  return attempts.length ? (
    <ApplyActivity attempts={attempts} />
  ) : (
    <div className="card p-10 text-center text-slate-500">Nothing yet. Turn on auto-apply and everything the agent does shows up here.</div>
  );
}
