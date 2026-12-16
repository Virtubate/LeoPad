import "server-only";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";

/**
 * The admin is the account flagged `members.is_admin`. On a test copy, ADMIN_EMAIL names one
 * more (the made-up test user), so the admin's pages can be tried without touching that flag.
 * Returns that email, or "" when it isn't set. Queries compare it as a parameter.
 */
export function extraAdmin(): string {
  return process.env.ADMIN_EMAIL?.trim().toLowerCase() ?? "";
}

/** SQL that is true when the access-list row `m` is an admin's. `extra` is the parameter holding `extraAdmin()`. */
export function isAdminRow(m: string, extra: string): string {
  return `(${m}.is_admin or ${m}.email = ${extra})`;
}

/** SQL that is true while the access-list row `m` gives access: not turned off, and inside its access period. */
export function memberOpen(m: string): string {
  return `(not ${m}.disabled and (${m}.access_from is null or ${m}.access_from <= now()) and (${m}.access_until is null or ${m}.access_until > now()))`;
}

/**
 * SQL that is true while the account `userId` (a column or parameter) has access: the admin
 * hasn't turned it off and its access period hasn't ended. Scheduled work uses it so nothing is
 * sent or spent for an account without access.
 */
export function accountOpen(userId: string): string {
  return `not exists (select 1 from members m join users mu on mu.email = m.email where mu.id = ${userId} and not ${memberOpen("m")})`;
}

// No 0, 1, I, L or O, which are easy to misread.
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** A new personal invite code, like "K7QM-2HXD-9RVB". */
export function newInviteCode(): string {
  const letters = Array.from({ length: 12 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
  return letters.replace(/(.{4})(?=.)/g, "$1-");
}

/** Whether a typed code is the expected one, ignoring case, spaces and dashes. */
export function sameCode(typed: unknown, expected: string): boolean {
  if (typeof typed !== "string" || !expected) return false;
  const digest = (s: string) => createHash("sha256").update(s.toUpperCase().replace(/[^A-Z0-9]/g, "")).digest();
  return timingSafeEqual(digest(typed), digest(expected));
}
