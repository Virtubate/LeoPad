import { randomUUID } from "node:crypto";
import type { Page } from "playwright-core";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Documents } from "@/lib/apply/documents";
import { fillReport, type FillContext, type FillResult } from "@/lib/apply/forms/types";
import { sanitizeApplicationProfile } from "@/lib/profile/application-profile";

/**
 * Tries to send each kind of incomplete application through the real apply pipeline and confirms
 * it is refused. Only the outside world is faked: the browser, the form, and the step that makes
 * the documents (so a test can hand the pipeline a wrong package). The database is the in-memory one.
 */
const fake = vi.hoisted(() => ({
  docs: null as unknown,
  fill: null as unknown,
  browserOpened: 0,
  formFilled: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/core/live", () => ({ isLive: () => true, NOT_LIVE: "test copy" }));
vi.mock("@/lib/answers/notify", () => ({ sendQuestionEmails: async () => 0 }));
vi.mock("@/lib/apply/documents", () => ({ documentsFor: async () => fake.docs }));
vi.mock("@/lib/apply/browser", () => ({
  browserAvailable: () => true,
  openBrowser: async () => {
    fake.browserOpened++;
    const page = { setViewportSize: async () => undefined };
    return { sessionId: "test", close: async () => undefined, browser: { contexts: () => [{ pages: () => [page] }] } };
  },
}));
vi.mock("@/lib/apply/forms", () => ({
  formAdapter: () => ({
    questions: async () => ({ questions: [] }),
    fill: async () => {
      fake.formFilled++;
      return fake.fill;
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
  const jobs = Array.from({ length: 9 }, (_, i) => `greenhouse:acme:${i + 1}`);
  const OTHER = "greenhouse:other:99";
  const tailoredIds = new Map<string, string>();
  let next = 0;
  let db: typeof import("@/lib/core/db");
  let run: typeof import("@/lib/apply/run");
  let settings: typeof import("@/lib/apply/settings");

  /** A complete package for a job: its own tailored resume and a cover letter. */
  const complete = (jobKey: string): Documents => ({
    resume: { name: "Ada_Resume.pdf", buffer: tailored },
    coverLetter: { name: "Ada_Cover_Letter.pdf", buffer: letter },
    tailoredId: tailoredIds.get(jobKey) ?? null,
    tailoredFor: jobKey,
  });
  /** What the form reports after a submission that carried both documents. */
  const sent = (extra: Partial<FillResult> = {}): FillResult => ({
    status: "submitted", reason: "Confirmed.", unanswered: [], screenshot: null, coverLetterSlot: true,
    answers: [{ label: "Resume", value: "Ada_Resume.pdf" }, { label: "Cover letter", value: "Ada_Cover_Letter.pdf" }],
    ...extra,
  });
  const attempts = (jobKey: string) =>
    db.sql<{ status: string; reason: string }>("select status, reason from apply_attempts where user_id = $1 and job_key = $2", [userId, jobKey]);
  const halted = async () => (await settings.getApplySettings(userId)).haltedReason;

  beforeAll(async () => {
    db = await import("@/lib/core/db");
    run = await import("@/lib/apply/run");
    settings = await import("@/lib/apply/settings");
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
    fake.fill = sent();
  });

  /** Sends one wrong package and expects: refused, the reason recorded, and no browser opened. */
  async function refused(change: (docs: Documents) => Documents, problem: string) {
    const jobKey = jobs[next++];
    fake.docs = change(complete(jobKey));
    const result = await run.applyToJob(userId, jobKey, "submit");
    expect(result.status).toBe("failed");
    expect(result.reason).toBe(`Not sent: the application wasn't complete. ${problem}`);
    expect(await attempts(jobKey)).toEqual([{ status: "failed", reason: result.reason }]);
    expect(fake.browserOpened).toBe(0);
    expect(fake.formFilled).toBe(0);
    expect(await halted()).toBeNull();
  }

  it("sends a complete application, and the watchdog passes it", async () => {
    const jobKey = jobs[next++];
    fake.docs = complete(jobKey);
    const result = await run.applyToJob(userId, jobKey, "submit");
    expect(result).toMatchObject({ status: "submitted", reason: "Confirmed." });
    expect(fake.formFilled).toBe(1);
    expect(await halted()).toBeNull();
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

  it("stops all sending when an application slips out without its cover letter, until the user resumes", async () => {
    const jobKey = jobs[next++];
    fake.docs = complete(jobKey);
    // The form had a place for a cover letter and the fill reports it sent without one.
    fake.fill = sent({ answers: [{ label: "Resume", value: "Ada_Resume.pdf" }] });
    expect((await run.applyToJob(userId, jobKey, "submit")).status).toBe("submitted");
    expect(await halted()).toBe(
      `LeoPad stopped sending. The application to Acme ${next} (Systems Analyst ${next}) went out, but the form had a place for a cover letter and none was attached.`,
    );

    const after = jobs[next++];
    fake.docs = complete(after);
    fake.fill = sent();
    fake.browserOpened = 0;
    const blocked = await run.applyToJob(userId, after, "submit");
    expect(blocked).toMatchObject({ status: "skipped", blocked: true, reason: await halted() });
    expect(fake.browserOpened).toBe(0);
    expect(await attempts(after)).toEqual([]);

    const now = await import("@/lib/apply/now");
    expect(await now.startApplying(userId, 1)).toEqual({ error: "Sending is stopped. Resume it first.", status: 409 });

    await settings.clearHalt(userId);
    expect((await run.applyToJob(userId, after, "submit")).status).toBe("submitted");
    expect(await halted()).toBeNull();
  });

  it("stops all sending when the record shows the uploaded resume went out", async () => {
    const jobKey = jobs[next++];
    // The package claims to be tailored for this job, but the file is the uploaded resume.
    fake.docs = { ...complete(jobKey), resume: { name: "Ada_Resume.pdf", buffer: uploaded } };
    expect((await run.applyToJob(userId, jobKey, "submit")).status).toBe("submitted");
    expect(await halted()).toContain("the uploaded resume was sent, not the tailored one");
    await settings.clearHalt(userId);
  });
});

describe("the check on the filled form, before Submit", () => {
  // A page with nothing on it: the report only uses it for screenshots, which may fail.
  const page = { locator: () => { throw new Error("no page"); } } as unknown as Page;
  const withLetter: Pick<FillContext, "coverLetter"> = { coverLetter: { name: "Ada_Cover_Letter.pdf", buffer: letter } };
  const resume = { label: "Resume", value: "Ada_Resume.pdf" };

  it("passes a form holding the resume and the cover letter", async () => {
    const report = fillReport(page, "form", withLetter);
    report.slots.coverLetter = true;
    report.answers.push(resume, { label: "Cover letter", value: "Ada_Cover_Letter.pdf" });
    expect(await report.incomplete()).toBeNull();
  });

  it("passes a form that has no place for a cover letter", async () => {
    const report = fillReport(page, "form", withLetter);
    report.answers.push(resume);
    expect(await report.incomplete()).toBeNull();
    expect((await report.done("submitted", "Confirmed.")).coverLetterSlot).toBe(false);
  });

  it("stops a form whose resume didn't upload", async () => {
    const report = fillReport(page, "form", withLetter);
    expect(await report.incomplete()).toMatchObject({ status: "failed", reason: "Not sent: The resume wasn't uploaded to the form." });
  });

  it("stops a form whose cover letter place was left empty", async () => {
    const report = fillReport(page, "form", withLetter);
    report.slots.coverLetter = true;
    report.answers.push(resume);
    expect(await report.incomplete()).toMatchObject({
      status: "failed", reason: "Not sent: The form has a place for a cover letter and it wasn't uploaded.", coverLetterSlot: true,
    });
  });

  it("doesn't ask for a cover letter the user turned off", async () => {
    const report = fillReport(page, "form", { coverLetter: null });
    report.slots.coverLetter = true;
    report.answers.push(resume);
    expect(await report.incomplete()).toBeNull();
  });
});
