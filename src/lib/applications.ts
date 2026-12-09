export const STATUSES = ["saved", "applied", "interviewing", "offer", "rejected", "skipped"] as const;
export type Status = (typeof STATUSES)[number];

// Statuses meaning an application was actually sent.
export const SUBMITTED: ReadonlySet<Status> = new Set(["applied", "interviewing", "offer", "rejected"]);

export const REPOST_WINDOW_DAYS = 180;

export interface ExistingApplication {
  jobKey: string;
  roleKey: string;
  status: Status;
  appliedAt: Date | null;
}

export function isStatus(value: unknown): value is Status {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

/**
 * Finds an earlier submission of the same role under a different posting, which is how a
 * company reposting a job would otherwise lead to a second application.
 */
export function findDuplicateSubmission(
  existing: ExistingApplication[],
  jobKey: string,
  roleKey: string,
  now: Date = new Date(),
): ExistingApplication | null {
  const cutoff = now.getTime() - REPOST_WINDOW_DAYS * 86_400_000;
  return (
    existing.find(
      (a) =>
        a.jobKey !== jobKey &&
        a.roleKey === roleKey &&
        SUBMITTED.has(a.status) &&
        a.appliedAt !== null &&
        a.appliedAt.getTime() >= cutoff,
    ) ?? null
  );
}
