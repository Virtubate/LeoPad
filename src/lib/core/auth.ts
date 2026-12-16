import "server-only";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { extraAdmin, isAdminRow } from "./access";
import { sql } from "./db";
import { hashPassword, verifyPassword } from "./password";

const SESSION_COOKIE = "leopad_session";
const SESSION_DAYS = 30;
const MAX_FAILED_LOGINS = 8;
const LOCKOUT_MINUTES = 15;
let noAccountHash: Promise<string> | null = null;

/** Does the work of a password check when no account matches, so a sign-in takes as long for an unknown email as for a wrong password. */
async function spendPasswordCheck(password: string): Promise<void> {
  noAccountHash ??= hashPassword(randomBytes(24).toString("base64url"));
  await verifyPassword(password, await noAccountHash);
}

export interface User {
  id: string;
  email: string;
  /** Sees Settings, Admin and may change the access list. */
  admin: boolean;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function startSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await sql("insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)", [
    hashToken(token),
    userId,
    expires,
  ]);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
  });
}

/**
 * Sign-ups need INVITE_CODE. Without it sign-up is closed, except on a local dev server,
 * where the code is "local".
 */
export function inviteCodeAccepted(code: unknown): boolean {
  const expected = process.env.INVITE_CODE?.trim() || (process.env.NODE_ENV === "development" ? "local" : "");
  if (!expected || typeof code !== "string") return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(code.trim()), digest(expected));
}

/** True while the admin has this email on the access list and hasn't turned it off. A test copy's extra admin is always allowed. */
async function hasAccess(email: string): Promise<boolean> {
  if (email === extraAdmin()) return true;
  const rows = await sql("select 1 from members where email = $1 and not disabled", [email]);
  return rows.length > 0;
}

/** Creates the account when the admin has put this email on the access list. `status` is the HTTP status for an error. */
export async function signUp(email: string, password: string): Promise<{ error?: string; status?: number }> {
  const normalized = email.trim().toLowerCase();
  if (!(await hasAccess(normalized))) {
    return { error: "That email isn't on the invite list. Use the email address you were invited with.", status: 403 };
  }
  const existing = await sql("select 1 from users where email = $1", [normalized]);
  if (existing.length) return { error: "An account with that email already exists. Sign in instead.", status: 409 };
  const id = randomUUID();
  await sql("insert into users (id, email, password_hash) values ($1, $2, $3)", [
    id,
    normalized,
    await hashPassword(password),
  ]);
  // Every account has its line on the access list, the admin's own included.
  await sql("insert into members (email) values ($1) on conflict (email) do nothing", [normalized]);
  await startSession(id);
  return {};
}

export async function signIn(email: string, password: string): Promise<{ error?: string }> {
  const normalized = email.trim().toLowerCase();
  const [user] = await sql<{ id: string; password_hash: string; locked_until: Date | null }>(
    "select id, password_hash, locked_until from users where email = $1",
    [normalized],
  );
  const generic = { error: "That email and password don't match." };
  if (!user) {
    await spendPasswordCheck(password);
    return generic;
  }
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    return { error: `Too many attempts. Try again in ${LOCKOUT_MINUTES} minutes.` };
  }
  if (!(await verifyPassword(password, user.password_hash))) {
    await sql(
      `update users set failed_logins = failed_logins + 1,
         locked_until = case when failed_logins + 1 >= $2 then now() + make_interval(mins => $3) else locked_until end
       where id = $1`,
      [user.id, MAX_FAILED_LOGINS, LOCKOUT_MINUTES],
    );
    return generic;
  }
  if (!(await hasAccess(normalized))) return { error: "This account has been turned off. Ask the person who invited you." };
  await sql("update users set failed_logins = 0, locked_until = null where id = $1", [user.id]);
  await startSession(user.id);
  return {};
}

export async function signOut(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await sql("delete from sessions where token_hash = $1", [hashToken(token)]);
  store.delete(SESSION_COOKIE);
}

/** The signed-in user, while their email is still on the access list and not turned off. */
export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const [row] = await sql<User>(
    `select u.id, u.email, (u.email = $2 or coalesce(${isAdminRow("m", "$2")}, false)) as admin
     from sessions s join users u on u.id = s.user_id left join members m on m.email = u.email
     where s.token_hash = $1 and s.expires_at > now() and (u.email = $2 or not m.disabled)`,
    [hashToken(token), extraAdmin()],
  );
  return row ?? null;
}

/** For pages: sends signed-out visitors to the sign-in page. */
export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/");
  return user;
}
