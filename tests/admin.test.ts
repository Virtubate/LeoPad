import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The access list end to end, on the in-memory database: who can sign up and stay signed in,
 * what the admin can change, the locked daily limit, and the usage the admin sees. Only the
 * browser's cookie jar is faked.
 */
const jar = vi.hoisted(() => new Map<string, string>());

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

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
    expect(await auth.signUp(ADMIN, PASSWORD)).toEqual({});
  });
  afterAll(() => vi.unstubAllEnvs());
  beforeEach(() => jar.clear());

  it("lets a person sign up only with an invited email and the invite code", async () => {
    await members.addMember("pilot@example.com", "Pat Pilot", 7);

    const wrongCode = await signup.POST(post("/api/auth/signup", { email: "pilot@example.com", password: PASSWORD, inviteCode: "guess" }));
    expect(wrongCode.status).toBe(403);
    const notInvited = await signup.POST(post("/api/auth/signup", { email: "stranger@example.com", password: PASSWORD, inviteCode: "pilot-code" }));
    expect(notInvited.status).toBe(403);
    expect((await notInvited.json()).error).toMatch(/isn't on the invite list/);
    expect(await db.sql("select 1 from users where email in ('stranger@example.com', 'pilot@example.com')")).toEqual([]);

    const invited = await signup.POST(post("/api/auth/signup", { email: "Pilot@Example.com", password: PASSWORD, inviteCode: "pilot-code" }));
    expect(invited.status).toBe(200);
    expect((await auth.currentUser())?.email).toBe("pilot@example.com");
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
    const { notDisabled } = await import("@/lib/core/access");
    const id = await userId("pilot@example.com");
    const scheduled = () => db.sql(`select 1 from apply_settings s where s.user_id = $1 and ${notDisabled("s.user_id")}`, [id]);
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
    await members.updateMember("later@example.com", { disabled: true });
    expect(await auth.signUp("later@example.com", PASSWORD)).toMatchObject({ status: 403 });

    expect(await members.removeMember("later@example.com")).toEqual({ ok: true });
    expect(await auth.signUp("later@example.com", PASSWORD)).toMatchObject({ status: 403 });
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

    const view = await members.adminView();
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
    expect(view.members.at(-1)).toMatchObject({ email: "new@example.com", joinedAt: null });
  });

  it("the admin is the account flagged on the access list", async () => {
    const id = await userId("pilot@example.com");
    await actAs("pilot@example.com");
    expect(await auth.currentUser()).toMatchObject({ email: "pilot@example.com", admin: false });

    await db.sql("update members set is_admin = true where email = 'pilot@example.com'");
    expect(await auth.currentUser()).toMatchObject({ admin: true });
    expect(await settings.getApplySettings(id)).toMatchObject({ limitLocked: false });
    expect(await members.updateMember("pilot@example.com", { disabled: true })).toMatchObject({ status: 400 });
    expect((await members.adminView()).members.find((m) => m.email === "pilot@example.com")).toMatchObject({ isAdmin: true });

    await db.sql("update members set is_admin = false where email = 'pilot@example.com'");
    expect(await auth.currentUser()).toMatchObject({ admin: false });
    expect(await settings.getApplySettings(id)).toMatchObject({ limitLocked: true });
  });
});
