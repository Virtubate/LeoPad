import "server-only";
import { DEFAULT_TIME_ZONE, MAX_DAILY } from "@/lib/apply/settings";
import { dayStart } from "@/lib/apply/top";
import { appUrl } from "@/lib/answers/links";
import { extraAdmin, isAdminRow, memberOpen, newInviteCode } from "@/lib/core/access";
import { decrypt, encrypt } from "@/lib/core/crypto";
import { sql } from "@/lib/core/db";
import { isLive } from "@/lib/core/live";
import { USAGE_KINDS, type UsageKind } from "@/lib/core/usage";
import { inviteEmail, inviteLink, type Invite } from "./invite-mail";
import { mailSender } from "./invites";

/** How far back the usage figures look. */
export const USAGE_DAYS = 30;

export interface UsageLine {
  kind: string;
  label: string;
  calls: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
}

/** One line of the access list with what the person has done since joining. */
export interface MemberView {
  email: string;
  fullName: string;
  dailyLimit: number;
  disabled: boolean;
  isAdmin: boolean;
  /** Where they stand in their access period. */
  access: "open" | "not_started" | "ended";
  /** The period they have access, as ISO times; null means no limit on that side. */
  accessFrom: string | null;
  accessUntil: string | null;
  /** Their unused invite and the message to send them; null once they have an account. */
  invite: { code: string; link: string; text: string; emailedAt: string | null } | null;
  addedAt: string;
  /** When they created their account, or null while the invite is unused. */
  joinedAt: string | null;
  lastSignIn: string | null;
  autoApply: { enabled: boolean; pausedUntil: string | null; stoppedReason: string | null };
  /** What the agent tried for them (the Activity page), by outcome. */
  activity: { sentToday: number; sent7d: number; submitted: number; needsAnswers: number; failed: number; skipped: number; lastAt: string | null };
  /** Their Applications page, by status. */
  applications: { applied: number; interviewing: number; offer: number; rejected: number; saved: number };
  questionsWaiting: number;
  fits: { reviewed: number; strong: number; good: number };
  usage: { costUsd: number; costToday: number; calls: number; lines: UsageLine[]; browserSessions: number; browserMinutes: number };
}

export interface AdminView {
  members: MemberView[];
  /** AI calls in the same period that belong to no account on the list (a deleted account). */
  otherCostUsd: number;
  /** The address invite emails are sent from, or null when none is connected. */
  sender: string | null;
  /** False on a test copy, which sends no email. */
  canEmail: boolean;
}

/** Who an invite is from: the admin's name and the time zone its dates are written in. */
export async function inviter(admin: { id: string }): Promise<{ name: string; timeZone: string }> {
  const [row] = await sql<{ name: string | null; time_zone: string | null }>(
    `select m.full_name as name, s.time_zone from users u
     left join members m on m.email = u.email left join apply_settings s on s.user_id = u.id where u.id = $1`,
    [admin.id],
  );
  return { name: row?.name?.trim().split(/\s+/)[0] ?? "", timeZone: row?.time_zone ?? DEFAULT_TIME_ZONE };
}

const iso = (value: Date | string | null) => (value ? new Date(value).toISOString() : null);

/** Everyone on the access list, people with accounts first, with their activity, applications and usage. */
export async function adminView(admin: { id: string }): Promise<AdminView> {
  const [from, sender, people, attempts, applications, questions, fits, usage, browsers] = await Promise.all([
    inviter(admin),
    mailSender(),
    sql<{ email: string; full_name: string; daily_limit: number; disabled: boolean; is_admin: boolean; early: boolean; ended: boolean; access_from: Date | null; access_until: Date | null; invite_code: string | null; invited_at: Date | null; created_at: Date; user_id: string | null; joined_at: Date | null; last_sign_in: Date | null; enabled: boolean | null; paused_until: Date | null; stopped_reason: string | null }>(
      `select m.email, m.full_name, m.daily_limit, m.disabled, ${isAdminRow("m", "$1")} as is_admin,
              coalesce(m.access_from > now(), false) as early, coalesce(m.access_until <= now(), false) as ended,
              m.access_from, m.access_until, m.invite_code, m.invited_at, m.created_at, u.id as user_id, u.created_at as joined_at,
              (select max(x.created_at) from sessions x where x.user_id = u.id) as last_sign_in,
              s.enabled, case when s.paused_until > now() then s.paused_until end as paused_until, s.stopped_reason
       from members m left join users u on u.email = m.email left join apply_settings s on s.user_id = u.id
       order by (u.id is null), coalesce(u.created_at, m.created_at), m.email`,
      [extraAdmin()],
    ),
    sql<{ user_id: string; sent_today: number; sent_7d: number; submitted: number; needs_answers: number; failed: number; skipped: number; last_at: Date | null }>(
      `select t.user_id,
              count(*) filter (where t.status = 'submitted' and t.created_at >= ${dayStart(`coalesce(s.time_zone, '${DEFAULT_TIME_ZONE}')`)})::int as sent_today,
              count(*) filter (where t.status = 'submitted' and t.created_at >= now() - interval '7 days')::int as sent_7d,
              count(*) filter (where t.status = 'submitted')::int as submitted,
              count(*) filter (where t.status = 'needs_answers')::int as needs_answers,
              count(*) filter (where t.status = 'failed')::int as failed,
              count(*) filter (where t.status = 'skipped')::int as skipped,
              max(t.created_at) as last_at
       from apply_attempts t left join apply_settings s on s.user_id = t.user_id
       where t.mode = 'submit' group by t.user_id`,
    ),
    sql<{ user_id: string; status: string; n: number }>("select user_id, status, count(*)::int as n from applications group by user_id, status"),
    sql<{ user_id: string; n: number }>("select user_id, count(*)::int as n from application_questions where answer is null group by user_id"),
    sql<{ user_id: string; reviewed: number; strong: number; good: number }>(
      `select user_id, count(*)::int as reviewed, count(*) filter (where verdict = 'strong')::int as strong,
              count(*) filter (where verdict = 'good')::int as good
       from job_fits group by user_id`,
    ),
    sql<{ user_id: string | null; kind: string; calls: number; tokens_in: number; tokens_out: number; cost: number; cost_today: number }>(
      `select user_id, kind, count(*)::int as calls, sum(prompt_tokens)::float8 as tokens_in, sum(completion_tokens)::float8 as tokens_out,
              coalesce(sum(cost_usd), 0)::float8 as cost,
              coalesce(sum(cost_usd) filter (where created_at >= current_date), 0)::float8 as cost_today
       from ai_usage where created_at >= now() - make_interval(days => $1) group by user_id, kind`,
      [USAGE_DAYS],
    ),
    sql<{ user_id: string; sessions: number; seconds: number }>(
      `select user_id, count(*)::int as sessions, sum(seconds)::float8 as seconds
       from browser_usage where user_id is not null and created_at >= now() - make_interval(days => $1) group by user_id`,
      [USAGE_DAYS],
    ),
  ]);

  const known = new Set(people.flatMap((p) => (p.user_id ? [p.user_id] : [])));
  const members = people.map((p): MemberView => {
    const id = p.user_id;
    const tried = attempts.find((a) => a.user_id === id);
    const byStatus = (status: string) => applications.find((a) => a.user_id === id && a.status === status)?.n ?? 0;
    const fit = fits.find((f) => f.user_id === id);
    const browser = browsers.find((b) => b.user_id === id);
    const used = usage.filter((u) => id !== null && u.user_id === id);
    const lines = used
      .map((u) => ({ kind: u.kind, label: USAGE_KINDS[u.kind as UsageKind] ?? u.kind, calls: u.calls, tokensIn: u.tokens_in, tokensOut: u.tokens_out, costUsd: u.cost }))
      .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);
    const invite = !id && p.invite_code
      ? { email: p.email, fullName: p.full_name, code: decrypt(p.invite_code), dailyLimit: p.daily_limit, accessFrom: iso(p.access_from), accessUntil: iso(p.access_until) }
      : null;
    return {
      email: p.email,
      fullName: p.full_name,
      dailyLimit: p.daily_limit,
      disabled: p.disabled,
      isAdmin: p.is_admin,
      access: p.ended ? "ended" : p.early ? "not_started" : "open",
      accessFrom: iso(p.access_from),
      accessUntil: iso(p.access_until),
      invite: invite && {
        code: invite.code,
        link: inviteLink(appUrl(), invite),
        text: inviteEmail(invite, { ...from, appUrl: appUrl() }).text,
        emailedAt: iso(p.invited_at),
      },
      addedAt: iso(p.created_at)!,
      joinedAt: iso(p.joined_at),
      lastSignIn: iso(p.last_sign_in),
      autoApply: { enabled: p.enabled ?? false, pausedUntil: iso(p.paused_until), stoppedReason: p.stopped_reason },
      activity: {
        sentToday: tried?.sent_today ?? 0,
        sent7d: tried?.sent_7d ?? 0,
        submitted: tried?.submitted ?? 0,
        needsAnswers: tried?.needs_answers ?? 0,
        failed: tried?.failed ?? 0,
        skipped: tried?.skipped ?? 0,
        lastAt: iso(tried?.last_at ?? null),
      },
      applications: { applied: byStatus("applied"), interviewing: byStatus("interviewing"), offer: byStatus("offer"), rejected: byStatus("rejected"), saved: byStatus("saved") },
      questionsWaiting: questions.find((q) => q.user_id === id)?.n ?? 0,
      fits: { reviewed: fit?.reviewed ?? 0, strong: fit?.strong ?? 0, good: fit?.good ?? 0 },
      usage: {
        costUsd: lines.reduce((sum, l) => sum + l.costUsd, 0),
        costToday: used.reduce((sum, u) => sum + u.cost_today, 0),
        calls: lines.reduce((sum, l) => sum + l.calls, 0),
        lines,
        browserSessions: browser?.sessions ?? 0,
        browserMinutes: Math.round((browser?.seconds ?? 0) / 60),
      },
    };
  });
  const otherCostUsd = usage.filter((u) => !u.user_id || !known.has(u.user_id)).reduce((sum, u) => sum + u.cost, 0);
  return { members, otherCostUsd, sender, canEmail: isLive() };
}

async function isAdminEmail(email: string): Promise<boolean> {
  const rows = await sql(`select 1 from members m where m.email = $1 and ${isAdminRow("m", "$2")}`, [email, extraAdmin()]);
  return rows.length > 0;
}

export type MemberChange = { ok: true } | { error: string; status: number };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A person's email as it is stored, or null when it isn't an email address. */
export function memberEmail(value: unknown): string | null {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return EMAIL.test(email) && email.length <= 254 ? email : null;
}

/** A person's name as it is stored, or null when it is missing or too long. */
export function memberName(value: unknown): string | null {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  return name && name.length <= 100 ? name : null;
}

/** A daily limit the admin may set, or null. */
export function memberLimit(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_DAILY ? value : null;
}

export interface AccessPeriod {
  from: Date | null;
  until: Date | null;
}

/**
 * The access period from a request: each side an ISO time, or null or missing for no limit.
 * Returns null when a side isn't a time or the end isn't after the start.
 */
export function memberAccess(from: unknown, until: unknown): AccessPeriod | null {
  const time = (value: unknown) => {
    if (value === null || value === undefined || value === "") return null;
    const date = typeof value === "string" ? new Date(value) : new Date(NaN);
    return Number.isNaN(date.getTime()) ? undefined : date;
  };
  const period = { from: time(from), until: time(until) };
  if (period.from === undefined || period.until === undefined) return null;
  if (period.from && period.until && period.until <= period.from) return null;
  return { from: period.from, until: period.until };
}

/**
 * Puts a person on the access list with their own invite code, so they can create an account
 * with that email and that code, inside the access period when one is given.
 */
export async function addMember(email: string, fullName: string, dailyLimit: number, access: AccessPeriod = { from: null, until: null }): Promise<MemberChange> {
  const rows = await sql(
    `insert into members (email, full_name, daily_limit, invite_code, access_from, access_until)
     values ($1, $2, $3, $4, $5, $6) on conflict (email) do nothing returning email`,
    [email, fullName, dailyLimit, encrypt(newInviteCode()), access.from, access.until],
  );
  return rows.length ? { ok: true } : { error: "That email is already on the list.", status: 409 };
}

/** The unused invite for an email, to send or show; null when the person has an account or isn't on the list. */
export async function inviteFor(email: string): Promise<Invite | null> {
  const [row] = await sql<{ full_name: string; daily_limit: number; invite_code: string | null; access_from: Date | null; access_until: Date | null }>(
    `select m.full_name, m.daily_limit, m.invite_code, m.access_from, m.access_until from members m
     where m.email = $1 and not exists (select 1 from users u where u.email = m.email)`,
    [email],
  );
  if (!row?.invite_code) return null;
  return { email, fullName: row.full_name, code: decrypt(row.invite_code), dailyLimit: row.daily_limit, accessFrom: iso(row.access_from), accessUntil: iso(row.access_until) };
}

/** Replaces an unused invite's code, so the old one stops working. */
export async function newCode(email: string): Promise<MemberChange> {
  const rows = await sql(
    `update members m set invite_code = $2, invited_at = null, updated_at = now()
     where m.email = $1 and not exists (select 1 from users u where u.email = m.email) returning m.email`,
    [email, encrypt(newInviteCode())],
  );
  return rows.length ? { ok: true } : { error: "That person already has an account, so they don't need a code.", status: 409 };
}

/**
 * Changes a person's name, daily limit, access period, or whether their account is on. The limit
 * reaches their auto-apply settings in the same statement, and an account that is turned off or
 * outside its period is signed out everywhere. The admin's own line keeps its limit (set in
 * Auto-apply), has no access period and can't be turned off.
 */
export async function updateMember(email: string, change: { fullName?: string; dailyLimit?: number; disabled?: boolean; access?: AccessPeriod }): Promise<MemberChange> {
  const own = await isAdminEmail(email);
  if (own && change.disabled) return { error: "The admin account can't be turned off.", status: 400 };
  if (own && change.access && (change.access.from || change.access.until)) return { error: "The admin account has no access period.", status: 400 };
  const rows = await sql(
    `with m as (
       update members set full_name = coalesce($2, full_name), daily_limit = coalesce($3, daily_limit),
              disabled = coalesce($4, disabled),
              access_from = case when $6::boolean then $7::timestamptz else access_from end,
              access_until = case when $6::boolean then $8::timestamptz else access_until end,
              updated_at = now()
       where email = $1 returning email, daily_limit, ${memberOpen("members")} as open
     ), u as (
       select u.id from users u join m on m.email = u.email
     ), limits as (
       update apply_settings a set daily_limit = m.daily_limit, updated_at = now()
       from m, u where a.user_id = u.id and a.daily_limit <> m.daily_limit and not $5::boolean returning 1
     ), signed_out as (
       delete from sessions x using m, u where x.user_id = u.id and not m.open returning 1
     )
     select email from m`,
    [email, change.fullName ?? null, own ? null : change.dailyLimit ?? null, change.disabled ?? null, own, change.access !== undefined, change.access?.from ?? null, change.access?.until ?? null],
  );
  return rows.length ? { ok: true } : { error: "That person isn't on the list.", status: 404 };
}

/** Takes back an invite nobody has used. Someone with an account is turned off instead, which keeps their record. */
export async function removeMember(email: string): Promise<MemberChange> {
  if (await isAdminEmail(email)) return { error: "The admin account stays on the list.", status: 400 };
  const rows = await sql<{ removed: boolean }>(
    `with gone as (
       delete from members m where m.email = $1 and not exists (select 1 from users u where u.email = m.email) returning 1
     )
     select exists (select 1 from gone) as removed from members where email = $1`,
    [email],
  );
  if (!rows.length) return { error: "That person isn't on the list.", status: 404 };
  return rows[0].removed ? { ok: true } : { error: "That person already has an account. Turn the account off instead.", status: 409 };
}
