import type { HaltView } from "@/lib/apply/recover";

/**
 * Shown on every page while the watchdog has paused sending: what went wrong and what LeoPad is
 * doing about it. There is nothing to press: sending resumes by itself when its self-check passes.
 */
export function HaltNotice({ reason, halt, timeZone }: { reason: string; halt: HaltView | null; timeZone: string }) {
  const at = (iso: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  return (
    <div role="status" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 print:hidden">
      <p className="font-semibold">Sending is paused while LeoPad checks itself</p>
      <p className="mt-1">{reason}</p>
      <p className="mt-1 text-amber-900">
        {halt?.waitingForFix
          ? "Its checks keep finding the problem, so nothing more goes out until LeoPad is fixed. It checks itself again after each update and resumes when the check is clean."
          : halt?.checkedAt && halt.checkConclusive
            ? `Checked ${at(halt.checkedAt)}: not right yet. ${halt.checkNote ?? ""} It checks again within the hour and resumes when the check is clean.`
            : halt?.checkedAt
              ? `A check ${at(halt.checkedAt)} couldn't finish, so it is trying again. Sending resumes when a check is clean.`
              : "It is filling a form again as a test, without submitting it, and resumes sending when that comes back complete."}
      </p>
      <p className="mt-1 text-amber-900">You don&apos;t need to do anything.</p>
    </div>
  );
}
