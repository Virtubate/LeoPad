import "server-only";
import { sql } from "@/lib/core/db";

export const VERDICTS = ["strong", "good"] as const;
export const MAX_DAILY = 25;

export interface ApplySettings {
  enabled: boolean;
  dailyLimit: number;
  minVerdict: (typeof VERDICTS)[number];
}

export interface ApplySettingsView extends ApplySettings {
  pausedUntil: string | null;
  skipCompanies: string[];
}

export async function getApplySettings(userId: string): Promise<ApplySettingsView> {
  const [row] = await sql<{ enabled: boolean; daily_limit: number; min_verdict: string; paused_until: Date | null; skip_companies: string[] }>(
    "select enabled, daily_limit, min_verdict, case when paused_until > now() then paused_until end as paused_until, skip_companies from apply_settings where user_id = $1",
    [userId],
  );
  return {
    enabled: row?.enabled ?? false,
    dailyLimit: row?.daily_limit ?? 10,
    minVerdict: row?.min_verdict === "strong" ? "strong" : "good",
    pausedUntil: row?.paused_until ? new Date(row.paused_until).toISOString() : null,
    skipCompanies: row?.skip_companies ?? [],
  };
}

/** Replaces the list of companies auto-apply never applies to. */
export async function saveSkipCompanies(userId: string, companies: string[]): Promise<void> {
  await sql(
    `insert into apply_settings (user_id, skip_companies, updated_at) values ($1, $2, now())
     on conflict (user_id) do update set skip_companies = excluded.skip_companies, updated_at = now()`,
    [userId, companies],
  );
}

/** Pauses scheduled applications until `until`, or resumes them when null. */
export async function setPause(userId: string, until: Date | null): Promise<void> {
  await sql(
    `insert into apply_settings (user_id, paused_until, updated_at) values ($1, $2, now())
     on conflict (user_id) do update set paused_until = excluded.paused_until, updated_at = now()`,
    [userId, until],
  );
}

export async function saveApplySettings(userId: string, s: ApplySettings): Promise<void> {
  await sql(
    `insert into apply_settings (user_id, enabled, daily_limit, min_verdict, updated_at) values ($1, $2, $3, $4, now())
     on conflict (user_id) do update set enabled = excluded.enabled, daily_limit = excluded.daily_limit,
       min_verdict = excluded.min_verdict, updated_at = now()`,
    [userId, s.enabled, s.dailyLimit, s.minVerdict],
  );
}
