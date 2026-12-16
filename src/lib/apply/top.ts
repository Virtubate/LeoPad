/** How many jobs "Auto-apply top" sends at once: one takes about a minute, and a function run gets five. */
export const TOP_COUNT = 3;

/** Which day auto-apply should reach the job at queue position `index`, counting today as 0. */
export function queueDay(index: number, dailyLimit: number, roomToday: number): number {
  if (index < roomToday) return 0;
  return 1 + Math.floor((index - roomToday) / Math.max(1, dailyLimit));
}

/** How long a job stays out of the queue after an attempt that didn't send it. */
export const HOLD = { firstFailureHours: 6, captchaHours: 1, failedDays: 3, skippedDays: 7, employerLimitDays: 30 } as const;

/** A failure whose saved reason names a captcha. The queue's SQL makes the same test (`ilike '%captcha%'`). */
const captchaStop = (reason: string | null | undefined) => /captcha/i.test(reason ?? "");

/**
 * When auto-apply tries a job again. A first failure is often passing (a slow page), so it gets
 * another try the same day. A captcha is decided anew for every browser and stops the form before
 * it is sent, so that try comes after an hour. A job that failed twice within a week waits three days.
 */
export function retryAt(status: "failed" | "skipped", at: Date, failures: number, reason?: string | null): Date {
  const hours = status === "skipped" ? HOLD.skippedDays * 24
    : failures >= 2 ? HOLD.failedDays * 24
    : captchaStop(reason) ? HOLD.captchaHours : HOLD.firstFailureHours;
  return new Date(at.getTime() + hours * 3_600_000);
}

/** SQL for the start of today in a time zone, given as a column or a text parameter ("s.time_zone", "$2::text"). */
export const dayStart = (zone: string) => `(date_trunc('day', now() at time zone ${zone}) at time zone ${zone})`;

/** A time zone name the database and the browser both know, like "America/Los_Angeles". */
export function validTimeZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone || zone.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
