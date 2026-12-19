import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TailorResult } from "@/lib/documents/tailoring";

/**
 * The documents an application goes out with, when the AI's tailoring has to be asked for twice.
 * Only the AI step is faked; the database is the in-memory one.
 */
/** `replies` are made when asked for, as the real step saves its document only then. */
const fake = vi.hoisted(() => ({ replies: [] as (() => unknown)[], calls: 0 }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/documents/tailoring", () => ({
  tailorForJob: async () => {
    fake.calls++;
    return fake.replies.shift()!();
  },
}));

describe("documentsFor", () => {
  const userId = randomUUID();
  const job = { key: "greenhouse:acme:1", title: "Analyst", company: "Acme", url: "", description: "", remote: false, location: "", active: true };
  const thrownAway: TailorResult = { ok: false, status: 502, error: "The AI changed too much of your resume, so LeoPad didn't use it. Try again." };
  let db: typeof import("@/lib/core/db");
  let documents: typeof import("@/lib/apply/documents");

  /** A tailoring the AI step hands back, saved the way the real step saves it. */
  async function tailored(): Promise<TailorResult> {
    const id = randomUUID();
    const doc = {
      version: 2, header: { name: "ADA BYRON", tagline: "SYSTEMS", contact: "San Diego, CA" },
      sections: [{ title: "Summary", paragraphs: ["Analyst with ERP experience."], entries: [], roles: [] }],
      coverLetter: "Dear Acme, I build systems. Ada", changes: [],
    };
    await db.sql("insert into tailored_documents (id, user_id, job_key, focus_role, content, model) values ($1, $2, $3, 'Analyst', $4, 'test')", [id, userId, job.key, JSON.stringify(doc)]);
    return { ok: true, id, doc, model: "test" } as unknown as TailorResult;
  }
  const plenty = () => Date.now() + 250_000;

  beforeAll(async () => {
    db = await import("@/lib/core/db");
    documents = await import("@/lib/apply/documents");
    await db.sql("insert into users (id, email, password_hash) values ($1, 'ada.docs@example.test', 'x')", [userId]);
    await db.sql("insert into profiles (user_id, data, resume_pdf) values ($1, '{\"fullName\":\"Ada Byron\"}', $2)", [userId, Buffer.from("%PDF-1.7 uploaded")]);
    await db.sql(
      `insert into jobs (key, source, board, company, external_id, title, url, apply_url, location, description)
       values ($1, 'greenhouse', 'acme', 'Acme', $1, 'Analyst', '', '', 'San Diego, CA', '')`,
      [job.key],
    );
  }, 60_000);

  beforeEach(async () => {
    fake.calls = 0;
    fake.replies = [];
    await db.sql("delete from tailored_documents where user_id = $1", [userId]);
  });

  it("asks for the tailoring once more when the first reply was thrown away", async () => {
    fake.replies = [() => thrownAway, tailored];
    const docs = await documents.documentsFor(userId, job, true, "Analyst", plenty());
    expect(fake.calls).toBe(2);
    expect(docs).toMatchObject({ tailoredFor: job.key, resume: { name: "Ada_Byron_Resume.pdf" }, coverLetter: { name: "Ada_Byron_Cover_Letter.pdf" } });
  });

  it("reports the failure, and never the plain resume, when the second reply is thrown away too", async () => {
    fake.replies = [() => thrownAway, () => thrownAway];
    expect(await documents.documentsFor(userId, job, true, "Analyst", plenty())).toEqual({ error: thrownAway.ok ? "" : thrownAway.error, forUser: false });
    expect(fake.calls).toBe(2);
  });

  it("doesn't ask twice without the time for a second reply and the form, or for a failure that would repeat", async () => {
    fake.replies = [() => thrownAway];
    expect(await documents.documentsFor(userId, job, true, "Analyst", Date.now() + 120_000)).toMatchObject({ forUser: false });
    expect(fake.calls).toBe(1);
    fake.replies = [() => ({ ok: false, status: 429, error: "You've tailored 80 resumes today. Try again tomorrow." })];
    expect(await documents.documentsFor(userId, job, true, "Analyst", plenty())).toMatchObject({ forUser: true });
    expect(fake.calls).toBe(2);
  });
});
