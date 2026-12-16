import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The access list end to end, on the in-memory database: who can sign up and stay signed in,
 * what the admin can change, the locked daily limit, and the usage the admin sees. Only the
 * browser's cookie jar is faked.
 */
const jar = vi.hoisted(() => new Map<string, string>());
/** The fake Gmail: whether it accepts the sign-in, and what was sent through it. */
const gmail = vi.hoisted(() => ({ accepts: true, sent: [] as { from: string; to: string; subject: string; text: string; html: string }[] }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

vi.mock("nodemailer", () => ({
  default: {
    createTransport: () => ({
      verify: async () => {
        if (!gmail.accepts) throw new Error("Invalid login");
      },
      sendMail: async (message: (typeof gmail.sent)[number]) => {
        if (!gmail.accepts) throw new Error("Invalid login");
        gmail.sent.push(message);
      },
      close: () => undefined,
    }),
  },
}));
process.env.LEOPAD_ENCRYPTION_KEY = "test-key-that-is-at-least-thirty-two-characters";

const ADMIN = "boss@example.com";
const PASSWORD = "a-long-enough-password";

function post(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { origin: "http://localhost", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("the access list", () => {
  let db: typeof import("@/lib/core/db");
  let auth: typeof import("@/lib/core/auth");
  let members: typeof import("@/lib/admin/members");
  let settings: typeof import("@/lib/apply/settings");
  let signup: typeof import("@/app/api/auth/signup/route");
  let adminRoute: typeof import("@/app/api/admin/members/route");

  let invites: typeof import("@/lib/admin/invites");
  let adminId = "";

  /** The personal invite code of someone who hasn't signed up yet. */
  const codeFor = async (email: string) => (await members.inviteFor(email))!.code;
  const userId = async (email: string) => (await db.sql<{ id: string }>("select id from users where email = $1", [email]))[0].id;
  /** Signs in as `email`, leaving that session in the cookie jar. */
  async function actAs(email: string) {
    jar.clear();
    expect(await auth.signIn(email, PASSWORD)).toEqual({});
  }

  beforeAll(async () => {
    vi.stubEnv("ADMIN_EMAIL", ADMIN);
    vi.stubEnv("INVITE_CODE", "pilot-code");
    db = await import("@/lib/core/db");
    auth = await import("@/lib/core/auth");
    members = await import("@/lib/admin/members");
    settings = await import("@/lib/apply/settings");
    signup = await import("@/app/api/auth/signup/route");
    adminRoute = await import("@/app/api/admin/members/route");
    invites = await import("@/lib/admin/invites");
    // The first account on a new copy: the extra admin, with the shared code.
    expect(await auth.signUp(ADMIN, PASSWORD, "wrong")).toMatchObject({ status: 403 });
    expect(await auth.signUp(ADMIN, PASSWORD, "pilot-code")).toEqual({});
    adminId = await userId(ADMIN);
  });
  afterAll(() => vi.unstubAllEnvs());
  beforeEach(() => jar.clear());

  it("lets a person sign up only with their invited email and their own invite code", async () => {
    await members.addMember("pilot@example.com", "Pat Pilot", 7);
    await members.addMember("other@example.com", "Olu Other", 5);
    const code = await codeFor("pilot@example.com");
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(await codeFor("other@example.com")).not.toBe(code);
    // The code is stored encrypted.
    expect((await db.sql<{ invite_code: string }>("select invite_code from members where email = 'pilot@example.com'"))[0].invite_code).not.toContain(code);

    const tries: [string, string][] = [
      ["pilot@example.com", "guess"],
      ["pilot@example.com", "pilot-code"], // the shared code doesn't open a personal invite
      ["pilot@example.com", await codeFor("other@example.com")], // someone else's code
      ["stranger@example.com", code], // an email that isn't on the list
      ["stranger@example.com", "pilot-code"],
    ];
    for (const [email, inviteCode] of tries) {
      const refused = await signup.POST(post("/api/auth/signup", { email, password: PASSWORD, inviteCode }));
      expect([email, inviteCode, refused.status]).toEqual([email, inviteCode, 403]);
      expect((await refused.json()).error).toMatch(/don't match an invitation/);
    }
    expect(await db.sql("select 1 from users where email in ('stranger@example.com', 'pilot@example.com')")).toEqual([]);

    // Typed in lower case without the dashes, with the email in another case.
    const invited = await signup.POST(post("/api/auth/signup", { email: "Pilot@Example.com", password: PASSWORD, inviteCode: code.toLowerCase().replaceAll("-", " ") }));
    expect(invited.status).toBe(200);
    expect((await auth.currentUser())?.email).toBe("pilot@example.com");
    // The code is used up.
    expect(await members.inviteFor("pilot@example.com")).toBeNull();
    expect(await db.sql("select invite_code from members where email = 'pilot@example.com'")).toEqual([{ invite_code: null }]);
  });

  it("keeps the daily limit the admin set, whatever the person saves", async () => {
    const id = await userId("pilot@example.com");
    // Before they have saved anything, they already see the admin's limit.
    expect(await settings.getApplySettings(id)).toMatchObject({ dailyLimit: 7, limitLocked: true });

    await settings.saveApplySettings(id, { enabled: true, dailyLimit: 25, minVerdict: "strong" });
    expect(await settings.getApplySettings(id)).toMatchObject({ enabled: true, dailyLimit: 7, minVerdict: "strong", limitLocked: true });
    expect(await db.sql("select daily_limit from apply_settings where user_id = $1", [id])).toEqual([{ daily_limit: 7 }]);

    // The admin's change reaches the settings the scheduler reads.
    expect(await members.updateMember("pilot@example.com", { dailyLimit: 3 })).toEqual({ ok: true });
    expect(await db.sql("select daily_limit from apply_settings where user_id = $1", [id])).toEqual([{ daily_limit: 3 }]);
    expect(await settings.getApplySettings(id)).toMatchObject({ dailyLimit: 3, enabled: true });
  });

  it("leaves the admin's own limit for the admin to set", async () => {
    const id = await userId(ADMIN);
    await settings.saveApplySettings(id, { enabled: true, dailyLimit: 20, minVerdict: "good" });
    expect(await settings.getApplySettings(id)).toMatchObject({ dailyLimit: 20, limitLocked: false });
    expect(await members.updateMember(ADMIN, { dailyLimit: 2, fullName: "The Boss" })).toEqual({ ok: true });
    expect(await settings.getApplySettings(id)).toMatchObject({ dailyLimit: 20, limitLocked: false });
    expect(await members.updateMember(ADMIN, { disabled: true })).toMatchObject({ status: 400 });
    expect(await members.removeMember(ADMIN)).toMatchObject({ status: 400 });
  });

  it("turning an account off signs the person out, keeps them out, and stops their scheduled work", async () => {
    const { accountOpen } = await import("@/lib/core/access");
    const id = await userId("pilot@example.com");
    const scheduled = () => db.sql(`select 1 from apply_settings s where s.user_id = $1 and ${accountOpen("s.user_id")}`, [id]);
    await actAs("pilot@example.com");
    expect(await auth.currentUser()).not.toBeNull();
    expect(await scheduled()).toHaveLength(1);

    expect(await members.updateMember("pilot@example.com", { disabled: true })).toEqual({ ok: true });
    expect(await auth.currentUser()).toBeNull();
    expect(await db.sql("select 1 from sessions where user_id = $1", [id])).toEqual([]);
    expect(await scheduled()).toEqual([]);
    expect((await auth.signIn("pilot@example.com", PASSWORD)).error).toMatch(/turned off/);
    expect(await auth.currentUser()).toBeNull();

    // A session that somehow outlived the switch is refused too.
    await members.updateMember("pilot@example.com", { disabled: false });
    await actAs("pilot@example.com");
    await db.sql("update members set disabled = true where email = 'pilot@example.com'");
    expect(await auth.currentUser()).toBeNull();
    await db.sql("update members set disabled = false where email = 'pilot@example.com'");
    expect((await auth.currentUser())?.email).toBe("pilot@example.com");
  });

  it("a blocked invite can't be used, and only an unused invite can be removed", async () => {
    await members.addMember("later@example.com", "Lee Later", 5);
    expect(await members.addMember("later@example.com", "Lee Later", 5)).toMatchObject({ status: 409 });
    const code = await codeFor("later@example.com");
    await members.updateMember("later@example.com", { disabled: true });
    expect(await auth.signUp("later@example.com", PASSWORD, code)).toMatchObject({ status: 403 });

    // A new code replaces the old one.
    await members.updateMember("later@example.com", { disabled: false });
    expect(await members.newCode("later@example.com")).toEqual({ ok: true });
    expect(await codeFor("later@example.com")).not.toBe(code);
    expect(await auth.signUp("later@example.com", PASSWORD, code)).toMatchObject({ status: 403 });
    expect(await members.newCode("pilot@example.com")).toMatchObject({ status: 409 });

    expect(await members.removeMember("later@example.com")).toEqual({ ok: true });
    expect(await auth.signUp("later@example.com", PASSWORD, await codeFor("other@example.com"))).toMatchObject({ status: 403 });
    expect(await members.removeMember("pilot@example.com")).toMatchObject({ status: 409 });
    expect(await members.removeMember("nobody@example.com")).toMatchObject({ status: 404 });
    expect(await db.sql("select 1 from users where email = 'pilot@example.com'")).toHaveLength(1);
  });

  it("only the admin can change the list", async () => {
    const add = { action: "add", email: "new@example.com", fullName: "Nia New", dailyLimit: 4 };
    expect((await adminRoute.POST(post("/api/admin/members", add))).status).toBe(401);
    await actAs("pilot@example.com");
    expect((await adminRoute.POST(post("/api/admin/members", add))).status).toBe(404);
    expect(await db.sql("select 1 from members where email = 'new@example.com'")).toEqual([]);

    await actAs(ADMIN);
    expect((await adminRoute.POST(post("/api/admin/members", { ...add, dailyLimit: 26 }))).status).toBe(400);
    expect((await adminRoute.POST(post("/api/admin/members", { ...add, fullName: " " }))).status).toBe(400);
    expect((await adminRoute.POST(post("/api/admin/members", { ...add, email: "not-an-email" }))).status).toBe(400);
    expect((await adminRoute.POST(post("/api/admin/members", add))).status).toBe(200);
    expect((await adminRoute.POST(post("/api/admin/members", { action: "update", email: "new@example.com", dailyLimit: 9 }))).status).toBe(200);
    expect(await db.sql("select full_name, daily_limit, disabled from members where email = 'new@example.com'")).toEqual([
      { full_name: "Nia New", daily_limit: 9, disabled: false },
    ]);
    expect((await adminRoute.POST(post("/api/admin/members", { action: "update", email: "nobody@example.com", dailyLimit: 9 }))).status).toBe(404);
  });

  it("shows the admin each person's activity, applications and what their AI calls cost", async () => {
    const { saveAttempt } = await import("@/lib/apply/attempts");
    const { recordUsage, recordBrowser } = await import("@/lib/core/usage");
    const { callOpenRouter } = await import("@/lib/ai/openrouter");
    const id = await userId("pilot@example.com");

    await saveAttempt(id, "greenhouse:acme:1", "submit", { status: "submitted", reason: "Confirmed." });
    await saveAttempt(id, "greenhouse:acme:2", "submit", { status: "submitted", reason: "Confirmed." });
    await saveAttempt(id, "greenhouse:acme:3", "submit", { status: "failed", reason: "A captcha blocked the form." });
    await saveAttempt(id, "greenhouse:acme:4", "dry_run", { status: "dry_run", reason: "Filled the form without submitting." });
    await db.sql(
      `insert into applications (id, user_id, job_key, company, title, role_key, url, status)
       values (gen_random_uuid(), $1, 'greenhouse:acme:1', 'Acme', 'Analyst', 'acme|analyst', 'https://example.com/1', 'applied'),
              (gen_random_uuid(), $1, 'greenhouse:acme:2', 'Acme', 'Owner', 'acme|owner', 'https://example.com/2', 'interviewing')`,
      [id],
    );

    // An AI call reports what it used; the record is kept against the person it was for.
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      Response.json({
        choices: [{ message: { content: "{\"ok\":true}" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1200, completion_tokens: 300, cost: 0.0125 },
      })) as typeof fetch;
    try {
      await callOpenRouter("key", "some/model", [{ role: "user", content: "hi" }], { onUsage: recordUsage(id, "tailor") });
      await callOpenRouter("key", "some/model", [{ role: "user", content: "hi" }], { onUsage: recordUsage(id, "fit") });
    } finally {
      globalThis.fetch = realFetch;
    }
    await recordBrowser(id, "greenhouse:acme:1", Date.now() - 125_000, false);
    // A call older than the period shown isn't counted.
    await db.sql("insert into ai_usage (user_id, kind, model, cost_usd, created_at) values ($1, 'fit', 'some/model', 5, now() - interval '45 days')", [id]);

    const view = await members.adminView({ id: adminId });
    const pilot = view.members.find((m) => m.email === "pilot@example.com")!;
    expect(pilot).toMatchObject({ fullName: "Pat Pilot", dailyLimit: 3, disabled: false, isAdmin: false });
    expect(pilot.joinedAt).not.toBeNull();
    expect(pilot.activity).toMatchObject({ sentToday: 2, sent7d: 2, submitted: 2, failed: 1, needsAnswers: 0, skipped: 0 });
    expect(pilot.applications).toMatchObject({ applied: 1, interviewing: 1, offer: 0 });
    expect(pilot.usage.calls).toBe(2);
    expect(pilot.usage.costUsd).toBeCloseTo(0.025, 6);
    expect(pilot.usage.costToday).toBeCloseTo(0.025, 6);
    expect(pilot.usage.lines.map((l) => [l.label, l.calls, l.tokensIn, l.tokensOut])).toEqual(
      expect.arrayContaining([["Resume and cover letter", 1, 1200, 300], ["Fit reviews", 1, 1200, 300]]),
    );
    expect(pilot.usage).toMatchObject({ browserSessions: 1, browserMinutes: 2 });

    const boss = view.members.find((m) => m.email === ADMIN)!;
    expect(boss).toMatchObject({ isAdmin: true, fullName: "The Boss" });
    expect(boss.usage.calls).toBe(0);
    // An invite nobody used yet is listed after the people with accounts.
    const unused = view.members.at(-1)!;
    expect(unused).toMatchObject({ email: "new@example.com", joinedAt: null, access: "open" });
    expect(unused.invite?.code).toBe(await codeFor("new@example.com"));
    expect(unused.invite?.text).toContain(unused.invite!.link);
    expect(pilot.invite).toBeNull();
  });

  it("the admin is the account flagged on the access list", async () => {
    const id = await userId("pilot@example.com");
    await actAs("pilot@example.com");
    expect(await auth.currentUser()).toMatchObject({ email: "pilot@example.com", admin: false });

    await db.sql("update members set is_admin = true where email = 'pilot@example.com'");
    expect(await auth.currentUser()).toMatchObject({ admin: true });
    expect(await settings.getApplySettings(id)).toMatchObject({ limitLocked: false });
    expect(await members.updateMember("pilot@example.com", { disabled: true })).toMatchObject({ status: 400 });
    expect((await members.adminView({ id: adminId })).members.find((m) => m.email === "pilot@example.com")).toMatchObject({ isAdmin: true });

    await db.sql("update members set is_admin = false where email = 'pilot@example.com'");
    expect(await auth.currentUser()).toMatchObject({ admin: false });
    expect(await settings.getApplySettings(id)).toMatchObject({ limitLocked: true });
  });

  it("gives access only inside the period the admin set", async () => {
    const { accountOpen } = await import("@/lib/core/access");
    const id = await userId("pilot@example.com");
    const scheduled = () => db.sql(`select 1 from apply_settings s where s.user_id = $1 and ${accountOpen("s.user_id")}`, [id]);
    const day = 86_400_000;
    const at = (offset: number) => new Date(Date.now() + offset);
    const state = async () => (await members.adminView({ id: adminId })).members.find((m) => m.email === "pilot@example.com")!.access;
    await actAs("pilot@example.com");

    // Inside the period: nothing changes.
    expect(await members.updateMember("pilot@example.com", { access: { from: at(-day), until: at(7 * day) } })).toEqual({ ok: true });
    expect([await state(), (await auth.currentUser())?.email, (await scheduled()).length]).toEqual(["open", "pilot@example.com", 1]);

    // The period ended: signed out, can't sign in, nothing scheduled.
    await members.updateMember("pilot@example.com", { access: { from: at(-8 * day), until: at(-day) } });
    expect([await state(), await auth.currentUser(), (await scheduled()).length]).toEqual(["ended", null, 0]);
    expect(await db.sql("select 1 from sessions where user_id = $1", [id])).toEqual([]);
    expect((await auth.signIn("pilot@example.com", PASSWORD)).error).toMatch(/has ended/);

    // Not started yet.
    await members.updateMember("pilot@example.com", { access: { from: at(day), until: at(8 * day) } });
    expect([await state(), (await scheduled()).length]).toEqual(["not_started", 0]);
    expect((await auth.signIn("pilot@example.com", PASSWORD)).error).toMatch(/hasn't started/);

    // A session that is still around stops working the moment the period ends.
    await members.updateMember("pilot@example.com", { access: { from: null, until: at(day) } });
    await actAs("pilot@example.com");
    await db.sql("update members set access_until = now() - interval '1 minute' where email = 'pilot@example.com'");
    expect(await auth.currentUser()).toBeNull();

    // Extending it, or clearing the dates, gives access back; other changes leave the dates alone.
    await members.updateMember("pilot@example.com", { access: { from: null, until: null } });
    expect((await auth.currentUser())?.email).toBe("pilot@example.com");
    await members.updateMember("pilot@example.com", { access: { from: null, until: at(30 * day) } });
    await members.updateMember("pilot@example.com", { fullName: "Pat Pilot" });
    expect((await members.adminView({ id: adminId })).members.find((m) => m.email === "pilot@example.com")!.accessUntil).not.toBeNull();
    await members.updateMember("pilot@example.com", { access: { from: null, until: null } });

    // An invite can't be used before its period starts, and the admin has no period.
    await members.addMember("soon@example.com", "Sam Soon", 5, { from: at(day), until: at(8 * day) });
    expect((await auth.signUp("soon@example.com", PASSWORD, await codeFor("soon@example.com"))).error).toMatch(/hasn't started/);
    expect(await members.updateMember(ADMIN, { access: { from: null, until: at(day) } })).toMatchObject({ status: 400 });

    expect(members.memberAccess("2026-12-16T08:00:00.000Z", "2026-12-23T07:59:59.999Z")).toMatchObject({ from: new Date("2026-12-16T08:00:00.000Z") });
    expect(members.memberAccess(null, undefined)).toEqual({ from: null, until: null });
    expect(members.memberAccess("2026-12-23T08:00:00.000Z", "2026-12-16T08:00:00.000Z")).toBeNull();
    expect(members.memberAccess("next week", null)).toBeNull();
    expect(members.memberAccess(7, null)).toBeNull();
  });

  it("writes an invite with the link, the email, the code, the limit and the dates", async () => {
    const { inviteEmail, inviteLink } = await import("@/lib/admin/invite-mail");
    const invite = {
      email: "pat+jobs@example.com", fullName: "Pat <Pilot>", code: "K7QM-2HXD-9RVB", dailyLimit: 5,
      accessFrom: "2099-01-05T08:00:00.000Z", accessUntil: "2099-01-12T07:59:59.999Z",
    };
    const from = { name: "Rahul", appUrl: "https://leopad.example", timeZone: "America/Los_Angeles" };
    const link = inviteLink(from.appUrl, invite);
    expect(link).toBe("https://leopad.example/?invite=K7QM-2HXD-9RVB&email=pat%2Bjobs%40example.com");
    expect(Object.fromEntries(new URL(link).searchParams)).toEqual({ invite: invite.code, email: invite.email });

    const mail = inviteEmail(invite, from);
    expect(mail.subject).toBe("Your invitation to LeoPad");
    for (const part of ["Hi Pat,", "Rahul invited you to LeoPad", link, "Email: pat+jobs@example.com", "Invite code: K7QM-2HXD-9RVB", "up to 5 applications a day", "from January 5, 2099 to January 11, 2099"]) {
      expect(mail.text).toContain(part);
    }
    expect(mail.html).toContain("K7QM-2HXD-9RVB");
    expect(mail.html).not.toContain("<Pilot>");

    // No dates and no inviter name: neither is mentioned. A start already in the past isn't either.
    const open = inviteEmail({ ...invite, dailyLimit: 1, accessFrom: null, accessUntil: null }, { ...from, name: "" });
    expect(open.text).toContain("You're invited to LeoPad");
    expect(open.text).toContain("up to 1 application a day");
    expect(open.text).not.toContain("Your access runs");
    expect(inviteEmail({ ...invite, accessFrom: "2020-01-01T08:00:00.000Z" }, from).text).toContain("Your access runs until January 11, 2099.");
  });

  it("emails an invite from the connected address, and only on the live copy", async () => {
    await members.updateMember(ADMIN, { fullName: "Rahul Boss" });
    await members.addMember("mail@example.com", "Mia Mail", 6);
    const invite = (await members.inviteFor("mail@example.com"))!;
    const from = await members.inviter({ id: adminId });
    expect(from.name).toBe("Rahul");
    const emailedAt = async () => (await db.sql<{ invited_at: Date | null }>("select invited_at from members where email = 'mail@example.com'"))[0].invited_at;

    // A test copy sends nothing.
    await invites.connectSender("leopad.invites@gmail.com", "abcdabcdabcdabcd");
    expect(await invites.sendInvite(invite, from)).toMatch(/test copy/);
    expect(gmail.sent).toEqual([]);

    vi.stubEnv("LEOPAD_LIVE", "1");
    try {
      // No address connected: nothing to send from.
      await invites.disconnectSender();
      expect(await invites.mailSender()).toBeNull();
      expect(await invites.sendInvite(invite, from)).toMatch(/Connect an address/);

      // Gmail refuses the app password: nothing is stored.
      gmail.accepts = false;
      expect(await invites.connectSender("leopad.invites@gmail.com", "abcdabcdabcdabcd")).toMatch(/didn't accept/);
      expect(await invites.mailSender()).toBeNull();
      gmail.accepts = true;
      expect(await invites.connectSender("leopad.invites@gmail.com", "abcdabcdabcdabcd")).toBeNull();
      expect(await invites.mailSender()).toBe("leopad.invites@gmail.com");
      expect((await db.sql<{ secret_encrypted: string }>("select secret_encrypted from mail_sender"))[0].secret_encrypted).not.toContain("abcdabcd");

      expect(await invites.sendInvite(invite, from)).toBeNull();
      expect(gmail.sent).toHaveLength(1);
      expect(gmail.sent[0]).toMatchObject({ to: "mail@example.com", from: "LeoPad <leopad.invites@gmail.com>", subject: "Your invitation to LeoPad" });
      expect(gmail.sent[0].text).toContain(`Invite code: ${invite.code}`);
      expect(gmail.sent[0].text).toContain("Rahul invited you");
      expect(await emailedAt()).not.toBeNull();

      // Through the admin's route: adding with the box ticked emails the new person; a failed send still adds them.
      await actAs(ADMIN);
      const added = await adminRoute.POST(post("/api/admin/members", { action: "add", email: "two@example.com", fullName: "Tia Two", dailyLimit: 3, sendEmail: true }));
      expect(await added.json()).toEqual({ ok: true, emailed: true });
      expect(gmail.sent.at(-1)).toMatchObject({ to: "two@example.com" });
      expect(gmail.sent.at(-1)!.text).toContain(await codeFor("two@example.com"));

      gmail.accepts = false;
      const unsent = await adminRoute.POST(post("/api/admin/members", { action: "add", email: "three@example.com", fullName: "Theo Three", dailyLimit: 3, sendEmail: true }));
      expect(await unsent.json()).toMatchObject({ ok: true, emailed: false, emailProblem: expect.stringMatching(/didn't send/) });
      expect(await members.inviteFor("three@example.com")).not.toBeNull();
      gmail.accepts = true;
      expect((await adminRoute.POST(post("/api/admin/members", { action: "invite", email: "three@example.com" }))).status).toBe(200);
      expect(gmail.sent.at(-1)).toMatchObject({ to: "three@example.com" });
      // Someone who already has an account has no invite to send.
      expect((await adminRoute.POST(post("/api/admin/members", { action: "invite", email: "pilot@example.com" }))).status).toBe(400);
      expect((await adminRoute.POST(post("/api/admin/members", { action: "add", email: "four@example.com", fullName: "Fay Four", dailyLimit: 3, accessFrom: "2099-02-01T00:00:00Z", accessUntil: "2099-01-01T00:00:00Z" }))).status).toBe(400);

      // Only the admin can connect the sending address.
      const sender = await import("@/app/api/admin/sender/route");
      await actAs("pilot@example.com");
      expect((await sender.POST(post("/api/admin/sender", { disconnect: true }))).status).toBe(404);
      expect(await invites.mailSender()).toBe("leopad.invites@gmail.com");
      await actAs(ADMIN);
      expect((await sender.POST(post("/api/admin/sender", { address: "someone@outlook.com", appPassword: "abcdabcdabcdabcd" }))).status).toBe(400);
      expect((await sender.POST(post("/api/admin/sender", { address: "other.sender@gmail.com", appPassword: "abcd abcd abcd abcd" }))).status).toBe(200);
      expect(await invites.mailSender()).toBe("other.sender@gmail.com");
    } finally {
      vi.stubEnv("LEOPAD_LIVE", "");
    }
  });
});
