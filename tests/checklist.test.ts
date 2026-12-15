import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { formProblems, packageProblems, submissionProblems, type FormFacts, type PackageFacts, type SentFacts } from "@/lib/apply/checklist";

vi.mock("server-only", () => ({}));

const JOB = "greenhouse:acme:1";

describe("packageProblems (before a browser opens)", () => {
  const complete: PackageFacts = {
    jobKey: JOB, jobOpen: true, openQuestions: 0, wantsTailoring: true, wantsCoverLetter: true,
    tailoredFor: JOB, resumeIsPdf: true, coverLetterWritten: true,
  };

  it("passes a complete application", () => {
    expect(packageProblems(complete)).toEqual([]);
  });

  it("refuses the uploaded resume when Settings ask for a tailored one", () => {
    expect(packageProblems({ ...complete, tailoredFor: null })).toEqual(["The resume isn't tailored to this job."]);
  });

  it("refuses a resume tailored for another job", () => {
    expect(packageProblems({ ...complete, tailoredFor: "greenhouse:other:2" })).toEqual(["The resume was tailored for a different job."]);
  });

  it("refuses a missing cover letter when Settings ask for one", () => {
    expect(packageProblems({ ...complete, coverLetterWritten: false })).toEqual(["No cover letter was written."]);
  });

  it("refuses open questions, a closed job and a file that isn't a PDF", () => {
    expect(packageProblems({ ...complete, openQuestions: 2 })).toEqual(["2 questions still need your answer."]);
    expect(packageProblems({ ...complete, jobOpen: false })).toEqual(["The job is no longer open."]);
    expect(packageProblems({ ...complete, resumeIsPdf: false })).toEqual(["There is no resume PDF to upload."]);
  });

  it("lists every problem at once", () => {
    expect(packageProblems({ ...complete, tailoredFor: null, coverLetterWritten: false, openQuestions: 1 })).toHaveLength(3);
  });

  it("accepts the uploaded resume only when the user turned tailoring off", () => {
    expect(packageProblems({ ...complete, wantsTailoring: false, wantsCoverLetter: false, tailoredFor: null, coverLetterWritten: false })).toEqual([]);
  });
});

describe("formProblems (on the filled form, before Submit)", () => {
  const complete: FormFacts = { resumeUploaded: true, coverLetterSlot: true, coverLetterExpected: true, coverLetterUploaded: true };

  it("passes a form holding both documents, and one with no place for a cover letter", () => {
    expect(formProblems(complete)).toEqual([]);
    expect(formProblems({ ...complete, coverLetterSlot: false, coverLetterUploaded: false })).toEqual([]);
  });

  it("refuses a form without the resume", () => {
    expect(formProblems({ ...complete, resumeUploaded: false })).toEqual(["The resume wasn't uploaded to the form."]);
  });

  it("refuses a form whose cover letter slot was left empty", () => {
    expect(formProblems({ ...complete, coverLetterUploaded: false })).toEqual(["The form has a place for a cover letter and it wasn't uploaded."]);
  });
});

describe("submissionProblems (the watchdog, after a submission)", () => {
  const complete: SentFacts = {
    jobKey: JOB, wantsTailoring: true, wantsCoverLetter: true, resumeKept: true, sentUploadedResume: false,
    tailoredFor: JOB, coverLetterSlot: true, coverLetterAttached: true, blankAnswers: [],
  };

  it("passes a complete record", () => {
    expect(submissionProblems(complete)).toEqual([]);
    expect(submissionProblems({ ...complete, coverLetterSlot: false, coverLetterAttached: false })).toEqual([]);
  });

  it("catches what went wrong on December 14: the uploaded resume sent with no cover letter", () => {
    const problems = submissionProblems({ ...complete, tailoredFor: null, sentUploadedResume: true, coverLetterAttached: false });
    expect(problems).toEqual([
      "it went out without a tailored resume",
      "the uploaded resume was sent, not the tailored one",
      "the form had a place for a cover letter and none was attached",
    ]);
  });

  it("catches a resume for another job, a missing record and blank answers", () => {
    expect(submissionProblems({ ...complete, tailoredFor: "greenhouse:other:2" })).toEqual(["its resume was tailored for a different job"]);
    expect(submissionProblems({ ...complete, resumeKept: false })).toEqual(["there is no record of the resume that was sent"]);
    expect(submissionProblems({ ...complete, blankAnswers: ["Phone"] })).toEqual(["a field was recorded as blank (Phone)"]);
  });
});

describe("the watchdog on stored records", () => {
  const userId = randomUUID();
  const otherUser = randomUUID();
  const uploaded = Buffer.from("%PDF-uploaded resume");
  const tailoredPdf = Buffer.from("%PDF-tailored resume");
  const expected = { wantsTailoring: true, wantsCoverLetter: true, coverLetterSlot: true };
  let db: typeof import("@/lib/core/db");
  let audit: typeof import("@/lib/apply/audit");
  let attempts: typeof import("@/lib/apply/attempts");
  let settings: typeof import("@/lib/apply/settings");
  let tailoredId: string;
  let otherJobTailoredId: string;

  const halted = async (id = userId) => (await settings.getApplySettings(id)).haltedReason;
  const submitted = (extra: Parameters<typeof attempts.saveAttempt>[3] extends infer R ? Partial<R> : never) =>
    attempts.saveAttempt(userId, JOB, "submit", {
      status: "submitted", reason: "Confirmed.", answers: [{ label: "Resume", value: "Ada_Resume.pdf" }, { label: "Phone", value: "6195550123" }],
      tailoredId, coverLetterAttached: true, resumePdf: tailoredPdf, ...extra,
    });

  beforeAll(async () => {
    db = await import("@/lib/core/db");
    audit = await import("@/lib/apply/audit");
    attempts = await import("@/lib/apply/attempts");
    settings = await import("@/lib/apply/settings");
    for (const [id, email] of [[userId, "ada@example.test"], [otherUser, "grace@example.test"]]) {
      await db.sql("insert into users (id, email, password_hash) values ($1, $2, 'x')", [id, email]);
      await settings.saveApplySettings(id, { enabled: true, dailyLimit: 10, minVerdict: "good" });
    }
    await db.sql("insert into profiles (user_id, data, resume_pdf) values ($1, '{}', $2)", [userId, uploaded]);
    for (const key of [JOB, "greenhouse:other:2"]) {
      await db.sql(
        "insert into jobs (key, source, board, company, external_id, title, url, apply_url, location, description) values ($1, 'greenhouse', 'acme', 'Acme', $1, 'Systems Analyst', '', '', '', '')",
        [key],
      );
    }
    const document = async (jobKey: string) => {
      const id = randomUUID();
      await db.sql("insert into tailored_documents (id, user_id, job_key, focus_role, content, model) values ($1, $2, $3, 'Analyst', '{}', 'test')", [id, userId, jobKey]);
      return id;
    };
    tailoredId = await document(JOB);
    otherJobTailoredId = await document("greenhouse:other:2");
  }, 60_000);

  it("leaves sending on after a complete application", async () => {
    expect(await audit.auditSubmission(userId, await submitted({}), expected)).toEqual([]);
    expect(await halted()).toBeNull();
  });

  it("stops sending for everyone when the uploaded resume went out, and says why", async () => {
    const id = await submitted({ tailoredId: null, coverLetterAttached: false, resumePdf: uploaded });
    expect(await audit.auditSubmission(userId, id, expected)).toHaveLength(3);
    expect(await halted()).toBe(
      "LeoPad stopped sending. The application to Acme (Systems Analyst) went out, but it went out without a tailored resume; " +
        "the uploaded resume was sent, not the tailored one; the form had a place for a cover letter and none was attached.",
    );
    expect(await halted(otherUser)).toBe(settings.HALTED_ELSEWHERE);
  });

  it("stays stopped until the user resumes", async () => {
    expect(await audit.auditSubmission(userId, await submitted({}), expected)).toEqual([]);
    expect(await halted()).not.toBeNull();
    await settings.clearHalt(userId);
    expect(await halted()).toBeNull();
    expect(await halted(otherUser)).toBe(settings.HALTED_ELSEWHERE);
    await settings.clearHalt(otherUser);
  });

  it("stops sending for a resume tailored for another job, and for a record it can't find", async () => {
    expect(await audit.auditSubmission(userId, await submitted({ tailoredId: otherJobTailoredId }), expected)).toEqual(["its resume was tailored for a different job"]);
    expect(await halted()).toContain("tailored for a different job");
    await settings.clearHalt(userId);
    expect(await audit.auditSubmission(userId, randomUUID(), expected)).toEqual(["its record couldn't be found"]);
    expect(await halted()).toContain("couldn't be found");
    await settings.clearHalt(userId);
  });

  it("keeps a halted user out of the scheduler", async () => {
    await settings.haltSending(userId, "Stopped for the test.");
    const waiting = await db.sql<{ user_id: string }>("select user_id from apply_settings where enabled and halted_reason is null");
    expect(waiting.map((r) => r.user_id)).not.toContain(userId);
    await settings.clearHalt(userId);
    await settings.clearHalt(otherUser);
  });
});
