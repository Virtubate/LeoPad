import "server-only";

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

/**
 * SQL that is true while the account `userId` (a column or parameter) hasn't been turned off
 * by the admin. Scheduled work uses it so nothing is sent or spent for a disabled account.
 */
export function notDisabled(userId: string): string {
  return `not exists (select 1 from members m join users mu on mu.email = m.email where mu.id = ${userId} and m.disabled)`;
}
