import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { extraAdmin, isAdminRow, memberOpen, sameCode } from "./access";
import { decrypt } from "./crypto";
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
 * The shared invite code (INVITE_CODE), for an account that has no personal one: the first
 * account on a new copy. Without it such sign-ups are closed, except on a local dev server,
 * where the code is "local".
 */
export function inviteCodeAccepted(code: unknown): boolean {
  const expected = process.env.INVITE_CODE?.trim() || (process.env.NODE_ENV === "development" ? "local" : "");
  return sameCode(code, expected);
}

const NOT_INVITED = "That email and invite code don't match an invitation. Use the email address you were invited with and the code from your invitation. If you already created your account, sign in instead.";
const NOT_STARTED = "Your access to LeoPad hasn't started yet. Ask the person who invited you when it begins.";
const ENDED = "Your access to LeoPad has ended. Ask the person who invited you.";

interface Access {
  disabled: boolean;
  early: boolean;
  ended: boolean;
  invite_code: string | null;
}

/** The person's line on the access list, with where they stand in their access period. */
async function accessFor(email: string): Promise<Access | null> {
  const [row] = await sql<Access>(
    `select disabled, coalesce(access_from > now(), false) as early, coalesce(access_until <= now(), false) as ended, invite_code
     from members where email = $1`,
    [email],
  );
  return row ?? null;
}

/**
 * Creates the account when the admin has put this email on the access list and `code` is that
 * person's own invite code. `status` is the HTTP status for an error.
 */
export async function signUp(email: string, password: string, code: unknown): Promise<{ error?: string; status?: number }> {
  const normalized = email.trim().toLowerCase();
  const access = await accessFor(normalized);
  // A test copy's extra admin needs no line on the list, only the shared code.
  const open = normalized === extraAdmin();
  if (!open && (!access || access.disabled)) return { error: NOT_INVITED, status: 403 };
  const personal = access?.invite_code ? decrypt(access.invite_code) : null;
  if (!(personal ? sameCode(code, personal) : inviteCodeAccepted(code))) return { error: NOT_INVITED, status: 403 };
  if (!open && access?.early) return { error: NOT_STARTED, status: 403 };
  if (!open && access?.ended) return { error: ENDED, status: 403 };
  const existing = await sql("select 1 from users where email = $1", [normalized]);
  if (existing.length) return { error: "An account with that email already exists. Sign in instead.", status: 409 };
  const id = randomUUID();
  await sql("insert into users (id, email, password_hash) values ($1, $2, $3)", [
    id,
    normalized,
    await hashPassword(password),
  ]);
  // Every account has its line on the access list. An invite code is used up once the account exists.
  await sql(
    "insert into members (email) values ($1) on conflict (email) do update set invite_code = null, updated_at = now()",
    [normalized],
  );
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
  if (normalized !== extraAdmin()) {
    const access = await accessFor(normalized);
    if (!access || access.disabled) return { error: "This account has been turned off. Ask the person who invited you." };
    if (access.early) return { error: NOT_STARTED };
    if (access.ended) return { error: ENDED };
  }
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

/** The signed-in user, while their email is on the access list, not turned off, and inside its access period. */
export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const [row] = await sql<User>(
    `select u.id, u.email, (u.email = $2 or coalesce(${isAdminRow("m", "$2")}, false)) as admin
     from sessions s join users u on u.id = s.user_id left join members m on m.email = u.email
     where s.token_hash = $1 and s.expires_at > now() and (u.email = $2 or ${memberOpen("m")})`,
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
