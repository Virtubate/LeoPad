import "server-only";
import { randomUUID } from "node:crypto";
import { extraAdmin, isAdminRow } from "@/lib/core/access";
import { sql } from "@/lib/core/db";
import { codeVersion } from "@/lib/core/version";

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
  /** When not empty, auto-apply applies only to these companies. */
  onlyCompanies: string[];
  /** Where the user's day starts and ends, for the daily limit. */
  timeZone: string;
  /** Why scheduled applications can't go out right now, or null. */
  stoppedReason: string | null;
  /** Why the watchdog paused all sending, or null. Cleared by the self-check in `recover.ts`, never by the user. */
  haltedReason: string | null;
  /** The daily limit is set by the admin (Settings, Admin) and the user can't change it. */
  limitLocked: boolean;
}

export const DEFAULT_TIME_ZONE = "America/Los_Angeles";

/**
 * The daily limit the admin set for this account, or null for an admin's own account and for
 * one with no line on the access list. Such a limit replaces whatever the user picks.
 * `$1` is the user, `$2` is `extraAdmin()`.
 */
const ADMIN_LIMIT = `(select m.daily_limit from members m join users u on u.email = m.email where u.id = $1 and not ${isAdminRow("m", "$2")})`;

export async function getApplySettings(userId: string): Promise<ApplySettingsView> {
  const [row] = await sql<{ enabled: boolean | null; daily_limit: number | null; min_verdict: string | null; paused_until: Date | null; skip_companies: string[] | null; only_companies: string[] | null; time_zone: string | null; stopped_reason: string | null; halted_reason: string | null; admin_limit: number | null }>(
    `select s.enabled, s.daily_limit, s.min_verdict, case when s.paused_until > now() then s.paused_until end as paused_until,
            s.skip_companies, s.only_companies, s.time_zone, s.stopped_reason, s.halted_reason, ${ADMIN_LIMIT} as admin_limit
     from (select $1::uuid as user_id) me left join apply_settings s on s.user_id = me.user_id`,
    [userId, extraAdmin()],
  );
  return {
    enabled: row?.enabled ?? false,
    dailyLimit: row?.admin_limit ?? row?.daily_limit ?? 10,
    minVerdict: row?.min_verdict === "strong" ? "strong" : "good",
    pausedUntil: row?.paused_until ? new Date(row.paused_until).toISOString() : null,
    skipCompanies: row?.skip_companies ?? [],
    onlyCompanies: row?.only_companies ?? [],
    timeZone: row?.time_zone ?? DEFAULT_TIME_ZONE,
    stoppedReason: row?.stopped_reason ?? null,
    haltedReason: row?.halted_reason ?? null,
    limitLocked: row?.admin_limit != null,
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

/** Replaces the list of companies auto-apply is limited to; empty means any company. */
export async function saveOnlyCompanies(userId: string, companies: string[]): Promise<void> {
  await sql(
    `insert into apply_settings (user_id, only_companies, updated_at) values ($1, $2, now())
     on conflict (user_id) do update set only_companies = excluded.only_companies, updated_at = now()`,
    [userId, companies],
  );
}

/**
 * Records the time zone the user's browser reports, if the database knows it too: the scheduler's
 * query uses it, and a name Postgres rejects would stop that query for everyone.
 */
export async function saveTimeZone(userId: string, timeZone: string): Promise<void> {
  await sql(
    `insert into apply_settings (user_id, time_zone, updated_at)
     select $1, $2, now() where exists (select 1 from pg_timezone_names where name = $2)
     on conflict (user_id) do update set time_zone = excluded.time_zone`,
    [userId, timeZone],
  );
}

/** Records why scheduled applications can't go out for the user, or clears it with null. */
export async function setStoppedReason(userId: string, reason: string | null): Promise<void> {
  await sql("update apply_settings set stopped_reason = $2 where user_id = $1 and stopped_reason is distinct from $2", [userId, reason]);
}

export const HALTED_ELSEWHERE = "LeoPad paused sending because an application went out incomplete.";

/**
 * Pauses all sending after an application went out incomplete. The cause is most likely in the
 * code, so it would hit everyone: the user it happened to gets the details, everyone else a
 * short notice. Nobody is asked to do anything: `apply/recover.ts` checks the pipeline again and
 * resumes sending when it is sound. One statement, so a pause always has its `sending_halts` row.
 */
export async function haltSending(userId: string, reason: string, origin: { attemptId: string | null; jobKey: string }): Promise<void> {
  await sql(
    `with halt as (
       insert into sending_halts (id, user_id, attempt_id, job_key, reason, version)
       values ($1, $2, $3, $4, $5::text, $6) returning user_id
     )
     update apply_settings s set halted_reason = case when s.user_id = halt.user_id then $5::text else $7 end, halted_at = now()
     from halt where s.halted_reason is null`,
    [randomUUID(), userId, origin.attemptId, origin.jobKey, reason, codeVersion(), HALTED_ELSEWHERE],
  );
}

/** Lets sending continue for everyone and closes the open pauses, noting the release that cleared them. */
export async function resumeSending(note: string): Promise<void> {
  await sql(
    "update sending_halts set cleared_at = now(), cleared_version = $1, checked_at = now(), check_conclusive = true, check_note = $2 where cleared_at is null",
    [codeVersion(), note],
  );
  await sql("update apply_settings set halted_reason = null, halted_at = null where halted_reason is not null");
}

/** Pauses scheduled applications until `until`, or resumes them when null. */
export async function setPause(userId: string, until: Date | null): Promise<void> {
  await sql(
    `insert into apply_settings (user_id, paused_until, updated_at) values ($1, $2, now())
     on conflict (user_id) do update set paused_until = excluded.paused_until, updated_at = now()`,
    [userId, until],
  );
}

/** Saves the user's choices. Where the admin set the daily limit, that limit is kept whatever `dailyLimit` says. */
export async function saveApplySettings(userId: string, s: ApplySettings): Promise<void> {
  await sql(
    `insert into apply_settings (user_id, enabled, daily_limit, min_verdict, updated_at)
     values ($1, $3, coalesce(${ADMIN_LIMIT}, $4::int), $5, now())
     on conflict (user_id) do update set enabled = excluded.enabled, daily_limit = excluded.daily_limit,
       min_verdict = excluded.min_verdict, updated_at = now()`,
    [userId, extraAdmin(), s.enabled, s.dailyLimit, s.minVerdict],
  );
}
