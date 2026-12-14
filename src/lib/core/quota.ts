import "server-only";
import { sql } from "./db";

export const LIMITS = { tailor: 25, fit: 120, screen: 40, resume: 10, browser: 80, answer: 150, address: 200, ask: 60 } as const;
export type QuotaKind = keyof typeof LIMITS;

/**
 * Reserves `count` uses of a daily AI allowance before the call is made. The single
 * conditional upsert is atomic, so parallel requests can't overspend; deleting results
 * (such as fit reviews after a new resume) doesn't give uses back. Returns how many were granted.
 */
export async function reserve(userId: string, kind: QuotaKind, count = 1, limit: number = LIMITS[kind]): Promise<number> {
  for (let n = count; n > 0; n--) {
    const rows = await sql(
      `insert into ai_quota (user_id, kind, day, used) values ($1, $2, current_date, $3)
       on conflict (user_id, kind, day) do update set used = ai_quota.used + $3
       where ai_quota.used + $3 <= $4
       returning used`,
      [userId, kind, n, limit],
    );
    if (rows.length) return n;
  }
  return 0;
}

/** Gives back uses whose AI call failed, so errors don't eat the allowance. */
export async function release(userId: string, kind: QuotaKind, count: number): Promise<void> {
  if (count <= 0) return;
  await sql(
    "update ai_quota set used = greatest(used - $3, 0) where user_id = $1 and kind = $2 and day = current_date",
    [userId, kind, count],
  );
}

export async function usedToday(userId: string, kind: QuotaKind): Promise<number> {
  const [row] = await sql<{ used: number }>(
    "select used from ai_quota where user_id = $1 and kind = $2 and day = current_date",
    [userId, kind],
  );
  return row?.used ?? 0;
}
