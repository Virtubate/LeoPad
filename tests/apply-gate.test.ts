import { randomUUID } from "node:crypto";
import type { Locator, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Documents } from "@/lib/apply/documents";
import { EMPLOYER_LIMIT, fillReport, type FillContext } from "@/lib/apply/forms/types";
import { sanitizeApplicationProfile } from "@/lib/profile/application-profile";

/**
 * Tries to send each kind of incomplete application through the real apply pipeline and confirms
 * it is refused, and that a pause after a bad submission clears by itself. Only the outside world
 * is faked: the browser, the form, and the step that makes the documents (so a test can hand the
 * pipeline a wrong package). The database is the in-memory one.
 */
const fake = vi.hoisted(() => ({
  /** The package the documents step hands over for a job. */
  docs: (() => null) as (jobKey: string) => unknown,
  /** How the form behaves: whether it loads, has a place for a cover letter, and takes the upload. */
  form: { loads: true, coverLetterSlot: true, takesCoverLetter: true, capped: false },
  /** What the job board's own description of the form says about a place for a cover letter. */
  sitePlace: null as boolean | null,
  browserOpened: 0,
  formFilled: 0,
  /** The email address the form was given. */
  formEmail: "",
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/core/live", () => ({ isLive: () => true, NOT_LIVE: "test copy" }));
vi.mock("@/lib/answers/notify", () => ({ sendQuestionEmails: async () => 0 }));
vi.mock("@/lib/apply/documents", () => ({ documentsFor: async (_userId: string, job: { key: string }) => fake.docs(job.key) }));
vi.mock("@/lib/apply/browser", () => ({
  browserAvailable: () => true,
  openBrowser: async () => {
    fake.browserOpened++;
    const page = { setViewportSize: async () => undefined };
    return { sessionId: "test", close: async () => undefined, browser: { contexts: () => [{ pages: () => [page] }] } };
  },
}));
vi.mock("@/lib/apply/forms/places", () => ({ coverLetterPlaceOnSite: async () => fake.sitePlace }));
vi.mock("@/lib/apply/forms", () => ({
  sendAdapter: () => ({
    questions: async () => ({ questions: [] }),
    fill: async (_page: unknown, _jobKey: string, ctx: FillContext) => {
      fake.formFilled++;
      fake.formEmail = ctx.profile.contact.email;
      if (!fake.form.loads) return { status: "failed", reason: "A captcha blocked the form.", answers: [], unanswered: [], screenshot: null };
      if (fake.form.capped && ctx.submit) {
        return { status: "failed", reason: `${EMPLOYER_LIMIT} Ashby showed: "You have reached your application limit."`, answers: [], unanswered: [], screenshot: null, employerLimit: true };
      }
      const answers = [{ label: "Resume", value: ctx.resume.name }];
      if (ctx.coverLetter && fake.form.takesCoverLetter) answers.push({ label: "Cover letter", value: ctx.coverLetter.name });
      return {
        status: ctx.submit ? "submitted" : "dry_run", reason: ctx.submit ? "Confirmed." : "Filled the form without submitting.",
        answers, unanswered: [], screenshot: null, coverLetterSlot: fake.form.coverLetterSlot,
      };
    },
  }),
}));
process.env.LEOPAD_ENCRYPTION_KEY = "test-key-that-is-at-least-thirty-two-characters";

const pdf = (text: string) => Buffer.from(`%PDF-1.7 ${text}`);
const uploaded = pdf("the resume the user uploaded");
const tailored = pdf("a resume tailored for the job");
const letter = pdf("a cover letter");

describe("applying with an incomplete package", () => {
  const userId = randomUUID();
  const jobs = Array.from({ length: 16 }, (_, i) => `greenhouse:acme:${i + 1}`);
  const OTHER = "greenhouse:other:99";
  const tailoredIds = new Map<string, string>();
  let next = 0;
  let db: typeof import("@/lib/core/db");
  let run: typeof import("@/lib/apply/run");
  let settings: typeof import("@/lib/apply/settings");
  let recover: typeof import("@/lib/apply/recover");

  /** A complete package for a job: its own tailored resume and a cover letter. */
  const complete = (jobKey: string): Documents => ({
    resume: { name: "Ada_Resume.pdf", buffer: tailored },
    coverLetter: { name: "Ada_Cover_Letter.pdf", buffer: letter, text: "Dear Acme, I build systems. Ada" },
    tailoredId: tailoredIds.get(jobKey) ?? null,
    tailoredFor: jobKey,
  });
  /** The package says it is tailored for the job, but the file is the resume the user uploaded. */
  const wrongFile = (jobKey: string): Documents => ({ ...complete(jobKey), resume: { name: "Ada_Resume.pdf", buffer: uploaded } });
  const attempts = (jobKey: string, mode = "submit") =>
    db.sql<{ status: string; reason: string }>("select status, reason from apply_attempts where user_id = $1 and job_key = $2 and mode = $3", [userId, jobKey, mode]);
  const send = (jobKey: string) => run.applyToJob(userId, jobKey, "submit");
  /** Lets an hour pass since the last self-check. */
  const anHourLater = () => db.sql("update sending_halts set checked_at = checked_at - interval '61 minutes' where cleared_at is null");
  const release = (name: string) => vi.stubEnv("VERCEL_DEPLOYMENT_ID", name);
  const halted = async () => (await settings.getApplySettings(userId)).haltedReason;

  beforeAll(async () => {
    db = await import("@/lib/core/db");
    run = await import("@/lib/apply/run");
    settings = await import("@/lib/apply/settings");
    recover = await import("@/lib/apply/recover");
    const store = await import("@/lib/profile/application-store");
    await db.sql("insert into users (id, email, password_hash) values ($1, 'ada@example.test', 'x')", [userId]);
    await settings.saveApplySettings(userId, { enabled: true, dailyLimit: 10, minVerdict: "good" });
    await db.sql("insert into profiles (user_id, data, resume_pdf) values ($1, '{}', $2)", [userId, uploaded]);
    await store.saveApplicationProfile(userId, sanitizeApplicationProfile({
      contact: {
        firstName: "Ada", lastName: "Byron", email: "ada@example.test", phone: "(619) 555-0100",
        city: "San Diego", state: "CA", postalCode: "92101", country: "United States",
      },
      links: { linkedin: "https://www.linkedin.com/in/example" },
      workAuth: { authorizedUS: "yes", visaStatus: "US citizen", sponsorshipNow: "no", sponsorshipFuture: "no" },
      preferences: { relocate: "yes", workModes: ["Hybrid", "Remote"], salaryExpectation: "$120,000", earliestStart: "2 weeks after offer" },
      background: {
        currentTitle: "Systems Analyst", yearsExperience: "5",
        education: [{ school: "State University", degree: "MS", field: "Information Systems" }],
      },
      standard: { heardAbout: "Company careers page", over18: "yes", backgroundCheck: "yes", nonCompete: "no", relativesAtCompany: "no" },
      documents: { tailorResume: true, coverLetter: true },
    }));
    for (const [i, key] of [...jobs, OTHER].entries()) {
      await db.sql(
        `insert into jobs (key, source, board, company, external_id, title, url, apply_url, location, description)
         values ($1, 'greenhouse', 'acme', $2, $1, $3, '', '', 'San Diego, CA', '')`,
        [key, key === OTHER ? "Other" : `Acme ${i + 1}`, `Systems Analyst ${i + 1}`],
      );
      const id = randomUUID();
      await db.sql("insert into tailored_documents (id, user_id, job_key, focus_role, content, model) values ($1, $2, $3, 'Analyst', '{}', 'test')", [id, userId, key]);
      tailoredIds.set(key, id);
    }
  }, 60_000);

  beforeEach(() => {
    fake.browserOpened = 0;
    fake.formFilled = 0;
    fake.docs = complete;
    fake.form = { loads: true, coverLetterSlot: true, takesCoverLetter: true, capped: false };
    fake.sitePlace = null;
  });

  afterAll(() => vi.unstubAllEnvs());

  /** Sends one wrong package and expects: refused, the reason recorded, and no browser opened. */
  async function refused(change: (docs: Documents) => Documents, problem: string) {
    const jobKey = jobs[next++];
    fake.docs = (key) => change(complete(key));
    const result = await send(jobKey);
    expect(result.status).toBe("failed");
    expect(result.reason).toBe(`Not sent: the application wasn't complete. ${problem}`);
    expect(await attempts(jobKey)).toEqual([{ status: "failed", reason: result.reason }]);
    expect(fake.browserOpened).toBe(0);
    expect(fake.formFilled).toBe(0);
    expect(await halted()).toBeNull();
  }

  it("sends a complete application, and the watchdog passes it", async () => {
    const result = await send(jobs[next++]);
    expect(result).toMatchObject({ status: "submitted", reason: "Confirmed.", audit: [] });
    expect(fake.formFilled).toBe(1);
    expect(await halted()).toBeNull();
  });

  it("applies with the connected inbox's address, not the email typed in the profile", async () => {
    const store = await import("@/lib/profile/application-store");
    expect((await store.getApplicationProfile(userId))?.contact.email).toBe("ada@example.test");
    await db.sql("insert into email_accounts (user_id, address, secret_encrypted, status) values ($1, 'ada.applies@gmail.test', 'x', 'connected')", [userId]);
    try {
      expect((await send(jobs[next++])).status).toBe("submitted");
      // Sites send their security codes to the address on the form, and this is the only inbox LeoPad can read.
      expect(fake.formEmail).toBe("ada.applies@gmail.test");
      // Saving a profile with another address doesn't bring it back.
      const saved = (await store.getApplicationProfile(userId))!;
      await store.saveApplicationProfile(userId, { ...saved, contact: { ...saved.contact, email: "ada@school.test" } });
      expect((await store.getApplicationProfile(userId))?.contact.email).toBe("ada.applies@gmail.test");
    } finally {
      await db.sql("delete from email_accounts where user_id = $1", [userId]);
    }
    // With no inbox connected, the typed address is used.
    const saved = (await store.getApplicationProfile(userId))!;
    await store.saveApplicationProfile(userId, { ...saved, contact: { ...saved.contact, email: "ada@example.test" } });
    expect((await send(jobs[next++])).status).toBe("submitted");
    expect(fake.formEmail).toBe("ada@example.test");
    fake.formFilled = 0;
  });

  it("refuses the uploaded resume while tailoring is on", async () => {
    await refused((d) => ({ ...d, resume: { name: "Ada_Resume.pdf", buffer: uploaded }, tailoredId: null, tailoredFor: null }), "The resume isn't tailored to this job.");
  });

  it("refuses a resume tailored for a different job", async () => {
    await refused((d) => ({ ...d, tailoredId: tailoredIds.get(OTHER) ?? null, tailoredFor: OTHER }), "The resume was tailored for a different job.");
  });

  it("refuses a package with no cover letter while Settings ask for one", async () => {
    await refused((d) => ({ ...d, coverLetter: null }), "No cover letter was written.");
  });

  it("refuses a resume file that isn't a PDF", async () => {
    await refused((d) => ({ ...d, resume: { name: "Ada_Resume.pdf", buffer: Buffer.from("<html>error page</html>") } }), "There is no resume PDF to upload.");
  });

  it("refuses a package with several things wrong and names each one", async () => {
    await refused(
      (d) => ({ ...d, tailoredId: null, tailoredFor: null, coverLetter: null }),
      "The resume isn't tailored to this job. No cover letter was written.",
    );
  });

  it("pauses all sending when an application slips out without its cover letter, then resumes by itself once a test fill is complete", async () => {
    release("r1");
    const jobKey = jobs[next++];
    // The form has a place for a cover letter and doesn't take the upload, and the form check misses it.
    fake.form.takesCoverLetter = false;
    expect(await send(jobKey)).toMatchObject({ status: "submitted", audit: ["the form had a place for a cover letter and none was attached"] });
    const reason = `LeoPad paused sending. The application to Acme ${next} (Systems Analyst ${next}) went out, but the form had a place for a cover letter and none was attached.`;
    expect(await halted()).toBe(reason);

    // Nothing more goes out, by the scheduler's path or "Send next now".
    const after = jobs[next++];
    fake.browserOpened = 0;
    expect(await send(after)).toMatchObject({ status: "skipped", blocked: true, reason });
    expect(fake.browserOpened).toBe(0);
    expect(await attempts(after)).toEqual([]);
    const now = await import("@/lib/apply/now");
    expect(await now.startApplying(userId, 1)).toEqual({ error: "Sending is paused while LeoPad checks itself. It resumes on its own.", status: 409 });

    // The self-check fills the same form as a dry run. Still broken: sending stays paused.
    expect(await recover.recoverFromHalt()).toEqual({
      state: "still_wrong", note: "On a test fill, the form had a place for a cover letter and none was attached.", usedBrowser: true,
    });
    expect(await halted()).toBe(reason);
    expect(await recover.haltView()).toMatchObject({ checkConclusive: true, waitingForFix: false });
    // It doesn't check again right away.
    fake.formFilled = 0;
    expect(await recover.recoverFromHalt()).toEqual({ state: "not_due" });
    expect(fake.formFilled).toBe(0);

    // An hour later the form takes the cover letter: the check is clean and sending resumes, with nobody pressing anything.
    fake.form.takesCoverLetter = true;
    await anHourLater();
    expect(await recover.recoverFromHalt()).toMatchObject({ state: "resumed" });
    expect(await halted()).toBeNull();
    expect(await recover.haltView()).toBeNull();
    expect((await send(after)).status).toBe("submitted");
    // The checks themselves never submitted anything.
    expect(await attempts(jobKey)).toHaveLength(1);
    expect((await attempts(jobKey, "dry_run")).map((a) => a.status)).toEqual(["dry_run", "dry_run"]);
  });

  it("waits for a fix when a release that resumed itself sends another incomplete application", async () => {
    release("r1");
    fake.form.takesCoverLetter = false;
    expect((await send(jobs[next++])).status).toBe("submitted");
    expect(await halted()).not.toBeNull();
    // Release r1 already cleared itself once; its checks aren't trusted a second time.
    fake.form.takesCoverLetter = true;
    fake.formFilled = 0;
    expect(await recover.recoverFromHalt()).toEqual({ state: "waiting_for_fix" });
    expect(fake.formFilled).toBe(0);
    expect(await recover.haltView()).toMatchObject({ waitingForFix: true });
    expect(await halted()).not.toBeNull();

    // A new release checks itself straight away and resumes.
    release("r2");
    expect(await recover.recoverFromHalt()).toMatchObject({ state: "resumed" });
    expect(await halted()).toBeNull();
  });

  it("pauses when the record shows the uploaded resume went out, and tries again soon when a test fill can't finish", async () => {
    release("r3");
    fake.docs = wrongFile;
    expect((await send(jobs[next++])).status).toBe("submitted");
    expect(await halted()).toContain("the uploaded resume was sent, not the tailored one");

    // A captcha stops the test fill: no verdict, so it stays paused and tries again at the next run.
    fake.form.loads = false;
    expect(await recover.recoverFromHalt()).toEqual({ state: "inconclusive", note: "A captcha blocked the form.", usedBrowser: true });
    expect(await halted()).not.toBeNull();
    expect(await recover.haltView()).toMatchObject({ checkConclusive: false, waitingForFix: false });
    // The form loads, the file is still the uploaded resume: still wrong.
    fake.form.loads = true;
    expect(await recover.recoverFromHalt()).toMatchObject({ state: "still_wrong", note: "On a test fill, the uploaded resume was sent, not the tailored one." });
    // Fixed: resumes.
    fake.docs = complete;
    await anHourLater();
    expect(await recover.recoverFromHalt()).toMatchObject({ state: "resumed" });
    expect(await halted()).toBeNull();
  });

  it("stops checking on a release after four checks find the problem, until the next release", async () => {
    release("r4");
    fake.form.takesCoverLetter = false;
    expect((await send(jobs[next++])).status).toBe("submitted");
    for (let check = 1; check <= 4; check++) {
      expect((await recover.recoverFromHalt()).state).toBe("still_wrong");
      await anHourLater();
    }
    fake.formFilled = 0;
    expect(await recover.recoverFromHalt()).toEqual({ state: "waiting_for_fix" });
    expect(fake.formFilled).toBe(0);

    release("r5");
    expect((await recover.recoverFromHalt()).state).toBe("still_wrong");
    fake.form.takesCoverLetter = true;
    await anHourLater();
    expect((await recover.recoverFromHalt()).state).toBe("resumed");
    expect(await halted()).toBeNull();
  });

  it("pauses when the job board lists a place for a cover letter that the form filler never saw", async () => {
    release("r6");
    // The form filler reports no place and attaches nothing; the site's own description says there is one.
    fake.form = { loads: true, coverLetterSlot: false, takesCoverLetter: false, capped: false };
    fake.sitePlace = true;
    expect(await send(jobs[next++])).toMatchObject({ status: "submitted", audit: ["the form had a place for a cover letter and none was attached"] });
    expect(await halted()).not.toBeNull();
    // With no place on the site either, the same application is complete.
    await settings.resumeSending("Cleared by the test.");
    fake.sitePlace = false;
    expect(await send(jobs[next++])).toMatchObject({ status: "submitted", audit: [] });
    expect(await halted()).toBeNull();
  });

  it("sets a job aside when the employer's cap on applications stops it, and doesn't open that employer's other jobs", async () => {
    const [first, second, elsewhere] = ["greenhouse:capped:1", "greenhouse:capped:2", "greenhouse:roomy:1"];
    for (const [key, company, title] of [[first, "Capped Co", "Analyst"], [second, "capped co", "Planner"], [elsewhere, "Roomy Co", "Analyst"]]) {
      await db.sql(
        `insert into jobs (key, source, board, company, external_id, title, url, apply_url, location, description)
         values ($1, 'greenhouse', 'capped', $2, $1, $3, '', '', 'San Diego, CA', '')`,
        [key, company, title],
      );
      const id = randomUUID();
      await db.sql("insert into tailored_documents (id, user_id, job_key, focus_role, content, model) values ($1, $2, $3, 'Analyst', '{}', 'test')", [id, userId, key]);
      tailoredIds.set(key, id);
    }
    fake.form.capped = true;
    const stopped = await send(first);
    expect(stopped).toMatchObject({ status: "skipped", usedBrowser: true });
    expect(stopped.reason).toContain("reached that limit");
    expect(await attempts(first)).toEqual([{ status: "skipped", reason: stopped.reason }]);
    expect(await halted()).toBeNull();

    // The employer's other job is set aside with the same reason, and no browser opens for it, however often it comes up.
    fake.form.capped = false;
    fake.browserOpened = 0;
    for (let i = 0; i < 2; i++) expect(await send(second)).toMatchObject({ status: "skipped", reason: stopped.reason });
    expect(fake.browserOpened).toBe(0);
    // Other employers aren't touched.
    expect((await send(elsewhere)).status).toBe("submitted");

    // The hold ends 60 days after the employer's own refusal; the skips that followed don't extend it.
    await db.sql("update apply_attempts set created_at = now() - interval '59 days' where user_id = $1 and job_key = $2", [userId, first]);
    expect((await send(second)).status).toBe("skipped");
    await db.sql("update apply_attempts set created_at = now() - interval '61 days' where user_id = $1 and job_key = $2", [userId, first]);
    expect((await send(second)).status).toBe("submitted");
  });

  it("queues a company's two best fits and holds the rest, while Apply now still sends one", async () => {
    const queue = await import("@/lib/apply/queue");
    const keys = ["greenhouse:busy:1", "greenhouse:busy:2", "greenhouse:busy:3", "greenhouse:busy:4"];
    const [best, second, third, fourth] = keys;
    for (const [i, key] of keys.entries()) {
      await db.sql(
        `insert into jobs (key, source, board, company, external_id, title, url, apply_url, location, description)
         values ($1, 'greenhouse', 'busy', $2, $1, $3, '', '', 'San Diego, CA', '')`,
        [key, i === 1 ? "BUSY CO" : "Busy Co", ["Systems Analyst", "Data Planner", "Finance Manager", "Program Lead"][i]],
      );
      await db.sql("insert into job_fits (user_id, job_key, score, verdict, summary, requirements, model) values ($1, $2, $3, 'good', '', '[]', 'test')", [userId, key, 90 - i]);
      const id = randomUUID();
      await db.sql("insert into tailored_documents (id, user_id, job_key, focus_role, content, model) values ($1, $2, $3, 'Analyst', '{}', 'test')", [id, userId, key]);
      tailoredIds.set(key, id);
    }
    const state = () => queue.queueState(userId, "good");
    const queued = async () => (await state()).queue.map((j) => j.jobKey).filter((k) => keys.includes(k));
    const sentAt = (key: string, daysAgo: number) =>
      db.sql("update applications set applied_at = now() - make_interval(days => $3) where user_id = $1 and job_key = $2", [userId, key, daysAgo]);

    // No application yet: the two best fits are queued, and the others wait behind them.
    expect(await queued()).toEqual([best, second]);
    expect((await state()).waiting.get(third)).toMatchObject({ ahead: 2, room: { room: 2, cap: 2, days: 60, sent: 0, opensAt: null } });
    // A pinned job takes one of the two places.
    await db.sql("update job_fits set pinned_at = now() where user_id = $1 and job_key = $2", [userId, fourth]);
    expect(await queued()).toEqual([fourth, best]);
    await db.sql("update job_fits set pinned_at = null where user_id = $1 and job_key = $2", [userId, fourth]);

    // One sent: one place left. Two sent: none, until the older one is 60 days old.
    expect((await send(best)).status).toBe("submitted");
    expect(await queued()).toEqual([second]);
    expect((await send(second)).status).toBe("submitted");
    expect(await queued()).toEqual([]);
    expect((await state()).waiting.get(third)?.room).toMatchObject({ room: 0, sent: 2, refused: null });
    expect(await queue.nextJob(userId, "good")).not.toBe(third);
    await sentAt(best, 61);
    expect(await queued()).toEqual([third]);
    await sentAt(best, 0);

    // The limit is auto-apply's: the person can still send a third with Apply now.
    expect(await queued()).toEqual([]);
    expect((await send(third)).status).toBe("submitted");
    expect(await queued()).toEqual([]);
    await db.sql("delete from job_fits where user_id = $1 and job_key = any($2::text[])", [userId, keys]);
  });

  it("learns an employer's own limit from its refusal, whenever the refusal was saved", async () => {
    const queue = await import("@/lib/apply/queue");
    const keys = ["greenhouse:strict:1", "greenhouse:strict:2", "greenhouse:strict:3"];
    const [taken, refusedJob, other] = keys;
    for (const [i, key] of keys.entries()) {
      await db.sql(
        `insert into jobs (key, source, board, company, external_id, title, url, apply_url, location, description)
         values ($1, 'greenhouse', 'strict', 'Strict Co', $1, $2, '', '', 'San Diego, CA', '')`,
        [key, ["Systems Analyst", "Data Planner", "Finance Manager"][i]],
      );
      await db.sql("insert into job_fits (user_id, job_key, score, verdict, summary, requirements, model) values ($1, $2, $3, 'good', '', '[]', 'test')", [userId, key, 80 - i]);
      const id = randomUUID();
      await db.sql("insert into tailored_documents (id, user_id, job_key, focus_role, content, model) values ($1, $2, $3, 'Analyst', '{}', 'test')", [id, userId, key]);
      tailoredIds.set(key, id);
    }
    const room = async () => (await queue.companyRooms(userId)).get("strict co");
    const queued = async () => (await queue.queueState(userId, "good")).queue.map((j) => j.jobKey).filter((k) => keys.includes(k));

    expect((await send(taken)).status).toBe("submitted");
    // Saved before the wording was known as a limit: a failure with the employer's words in it.
    const said = "Thank you for your interest in opportunities at Strict Co! To ensure a fair and focused hiring process, we limit the number of applications so our team can give each one";
    await db.sql(
      "insert into apply_attempts (id, user_id, job_key, mode, status, reason, browser_session) values ($1, $2, $3, 'submit', 'failed', $4, 'session')",
      [randomUUID(), userId, refusedJob, `Ashby didn't take the application. It said: "${said}" Apply to this one yourself.`],
    );
    // It took one and refused the next: one per period from now on, and nothing until a period has passed since the refusal.
    expect(await room()).toMatchObject({ room: 0, cap: 1, days: 60, sent: 1 });
    expect((await room())?.refused).toContain("reached that limit");
    expect(await queued()).toEqual([]);
    // Apply now doesn't open a browser for an employer that already said no.
    fake.browserOpened = 0;
    expect(await send(other)).toMatchObject({ status: "skipped", reason: (await room())?.refused });
    expect(fake.browserOpened).toBe(0);

    // A period later the employer is open again, for one application.
    await db.sql("update apply_attempts set created_at = now() - interval '61 days' where user_id = $1 and job_key = any($2::text[])", [userId, keys]);
    await db.sql("update applications set applied_at = now() - interval '63 days' where user_id = $1 and job_key = $2", [userId, taken]);
    expect(await room()).toMatchObject({ room: 1, cap: 1, refused: null });
    expect(await queued()).toEqual([refusedJob]);
    await db.sql("delete from job_fits where user_id = $1 and job_key = any($2::text[])", [userId, keys]);
  });

  it("clears a pause that has no record behind it, since nothing else would", async () => {
    await db.sql("update apply_settings set halted_reason = 'left over', halted_at = now() where user_id = $1", [userId]);
    expect(await recover.recoverFromHalt()).toEqual({ state: "none" });
    expect(await halted()).toBeNull();
  });

  it("puts a job on hold back at the top of the queue when the person moves it, and holds it again if it fails again", async () => {
    const queue = await import("@/lib/apply/queue");
    const backlog = await import("@/lib/apply/backlog");
    const [HELD, FIRST] = ["greenhouse:acme:held", "greenhouse:acme:first"];
    for (const [key, score] of [[HELD, 70], [FIRST, 90]] as const) {
      await db.sql(
        `insert into jobs (key, source, board, company, external_id, title, url, apply_url, location, description)
         values ($1, 'greenhouse', 'acme', $2, $1, 'Analyst', '', '', 'San Diego, CA', '')`,
        [key, `Queue ${score}`],
      );
      await db.sql("insert into job_fits (user_id, job_key, score, verdict, summary, requirements, model) values ($1, $2, $3, 'good', '', '[]', 'test')", [userId, key, score]);
    }
    const fail = () =>
      db.sql("insert into apply_attempts (id, user_id, job_key, mode, status, reason) values ($1, $2, $3, 'submit', 'failed', 'A captcha blocked the form.')", [randomUUID(), userId, HELD]);
    const queued = async () => (await queue.upNext(userId, "good", 10)).map((j) => j.jobKey);

    expect(await queued()).toEqual([FIRST, HELD]);
    await fail();
    expect(await queued()).toEqual([FIRST]);
    expect(await backlog.pinFit(userId, HELD, true)).toBe(true);
    expect(await queued()).toEqual([HELD, FIRST]);
    await fail();
    expect(await queued()).toEqual([FIRST]);
    // Unpinned, the first failure counts again too.
    await backlog.pinFit(userId, HELD, false);
    expect(await queued()).toEqual([FIRST]);
    await db.sql("delete from job_fits where user_id = $1 and job_key = any($2::text[])", [userId, [HELD, FIRST]]);
  });
});

describe("the check on the filled form, before Submit", () => {
  // A page with nothing on it: the report only uses it for screenshots, which may fail.
  const page = { locator: () => { throw new Error("no page"); } } as unknown as Page;
  const file = { name: "Ada_Cover_Letter.pdf", buffer: letter, text: "Dear Acme, I build systems. Ada" };
  const withLetter: Pick<FillContext, "coverLetter" | "coverLetterPlace"> = { coverLetter: file, coverLetterPlace: false };
  const resume = { name: "Ada_Resume.pdf", buffer: tailored };

  /** A file field: `appears` is whether the form shows the file's name after taking it, `stays` whether it still does later. */
  function fileField(appears: boolean, stays = true) {
    let given = 0;
    const name = {
      waitFor: async () => { if (!appears) throw new Error("Timeout"); },
      isVisible: async () => appears && stays,
    };
    return {
      input: { setInputFiles: async () => { given++; } } as unknown as Locator,
      shownIn: { getByText: () => ({ first: () => name }) } as unknown as Locator,
      given: () => given,
    };
  }
  /** A text box that keeps what is typed in it, or silently doesn't. */
  function textBox(keeps: boolean) {
    let value = "";
    return { fill: async (text: string) => { if (keeps) value = text; }, inputValue: async () => value } as unknown as Locator;
  }

  it("passes a form that shows the resume and the cover letter", async () => {
    const report = fillReport(page, "form", withLetter);
    report.slots.coverLetter = true;
    const [r, c] = [fileField(true), fileField(true)];
    expect(await report.upload("Resume", r.input, r.shownIn, resume)).toBe(true);
    expect(await report.upload("Cover letter", c.input, c.shownIn, file)).toBe(true);
    expect(await report.incomplete()).toBeNull();
    expect(report.answers.map((a) => a.label)).toEqual(["Resume", "Cover letter"]);
  });

  it("passes a form that has no place for a cover letter", async () => {
    const report = fillReport(page, "form", withLetter);
    const r = fileField(true);
    await report.upload("Resume", r.input, r.shownIn, resume);
    expect(await report.incomplete()).toBeNull();
    expect((await report.done("submitted", "Confirmed.")).coverLetterSlot).toBe(false);
  });

  it("stops a form with no resume on it", async () => {
    const report = fillReport(page, "form", withLetter);
    expect(await report.incomplete()).toMatchObject({ status: "failed", reason: "Not sent: The resume isn't on the form." });
  });

  it("doesn't count a file the form never showed", async () => {
    const report = fillReport(page, "form", withLetter);
    const r = fileField(false);
    expect(await report.upload("Resume", r.input, r.shownIn, resume)).toBe(false);
    expect(r.given()).toBe(1);
    expect(report.answers).toEqual([]);
    expect(await report.incomplete()).toMatchObject({ status: "failed", reason: 'The form didn\'t take the answer for "Resume". LeoPad will try again.' });
  });

  it("stops a form that took the cover letter and then dropped it", async () => {
    const report = fillReport(page, "form", withLetter);
    report.slots.coverLetter = true;
    const [r, c] = [fileField(true), fileField(true, false)];
    await report.upload("Resume", r.input, r.shownIn, resume);
    await report.upload("Cover letter", c.input, c.shownIn, file);
    const result = await report.incomplete();
    expect(result).toMatchObject({ status: "failed", reason: "The form no longer shows the cover letter it was given. LeoPad will try again." });
    expect(result?.answers.map((a) => a.label)).toEqual(["Resume"]);
  });

  it("stops a form whose cover letter place was left empty", async () => {
    const report = fillReport(page, "form", withLetter);
    report.slots.coverLetter = true;
    const r = fileField(true);
    await report.upload("Resume", r.input, r.shownIn, resume);
    expect(await report.incomplete()).toMatchObject({
      status: "failed", reason: "Not sent: The form has a place for a cover letter and the letter isn't in it.", coverLetterSlot: true,
    });
  });

  it("stops a form when the job board lists a place for a cover letter that the form filler didn't find", async () => {
    const report = fillReport(page, "form", { coverLetter: file, coverLetterPlace: true });
    const r = fileField(true);
    await report.upload("Resume", r.input, r.shownIn, resume);
    expect(await report.incomplete()).toMatchObject({
      status: "failed", reason: "Not sent: The form has a place for a cover letter and the letter isn't in it.", coverLetterSlot: true,
    });
  });

  it("puts the letter in a text box when the form asks for it that way, and checks it stayed", async () => {
    const report = fillReport(page, "form", { coverLetter: file, coverLetterPlace: true });
    report.slots.coverLetter = true;
    const r = fileField(true);
    await report.upload("Resume", r.input, r.shownIn, resume);
    expect(await report.paste("Cover letter", textBox(true), file.text)).toBe(true);
    expect(await report.incomplete()).toBeNull();
    expect(report.answers.at(-1)).toEqual({ label: "Cover letter", value: "Pasted into the form's text box" });

    const lost = fillReport(page, "form", withLetter);
    expect(await lost.paste("Cover letter", textBox(false), file.text)).toBe(false);
    expect(lost.answers).toEqual([]);
  });

  it("puts each document on the form once", async () => {
    const report = fillReport(page, "form", withLetter);
    const [first, second] = [fileField(true), fileField(true)];
    await report.upload("Cover letter", first.input, first.shownIn, file);
    await report.upload("Cover letter", second.input, second.shownIn, file);
    expect(second.given()).toBe(0);
    expect(report.answers).toHaveLength(1);
  });

  it("doesn't ask for a cover letter the user turned off", async () => {
    const report = fillReport(page, "form", { coverLetter: null, coverLetterPlace: false });
    report.slots.coverLetter = true;
    const r = fileField(true);
    await report.upload("Resume", r.input, r.shownIn, resume);
    expect(await report.incomplete()).toBeNull();
  });
});
