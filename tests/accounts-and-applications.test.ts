import { describe, expect, it } from "vitest";
import { findDuplicateSubmission, type ExistingApplication } from "@/lib/apply/applications";
import { safeUrl } from "@/lib/core/client";
import { hashPassword, validateCredentials, verifyPassword } from "@/lib/core/password";
import { sanitizeProfile } from "@/lib/profile/profile";
import { suggestFromResume } from "@/lib/profile/resume";

describe("passwords", () => {
  it("verifies the right password only", async () => {
    const stored = await hashPassword("correct horse battery");
    expect(await verifyPassword("correct horse battery", stored)).toBe(true);
    expect(await verifyPassword("wrong password!!", stored)).toBe(false);
    expect(await verifyPassword("anything", "garbage")).toBe(false);
  });

  it("validates sign-up input", () => {
    expect(validateCredentials("a@b.co", "long enough pw")).toBeNull();
    expect(validateCredentials("not-an-email", "long enough pw")).toMatch(/email/);
    expect(validateCredentials("a@b.co", "short")).toMatch(/10 characters/);
  });
});

describe("findDuplicateSubmission", () => {
  const now = new Date("2026-12-09T00:00:00Z");
  const earlier: ExistingApplication = {
    jobKey: "ashby:acme:1",
    roleKey: "acme|product analyst",
    status: "applied",
    appliedAt: new Date("2026-11-20T00:00:00Z"),
  };

  it("flags a repost of a role already applied to", () => {
    expect(findDuplicateSubmission([earlier], "ashby:acme:2", "acme|product analyst", now)).toBe(earlier);
  });

  it("ignores the same posting, saved roles and old applications", () => {
    expect(findDuplicateSubmission([earlier], "ashby:acme:1", "acme|product analyst", now)).toBeNull();
    expect(
      findDuplicateSubmission([{ ...earlier, status: "saved", appliedAt: null }], "ashby:acme:2", earlier.roleKey, now),
    ).toBeNull();
    expect(
      findDuplicateSubmission([{ ...earlier, appliedAt: new Date("2026-01-01T00:00:00Z") }], "ashby:acme:2", earlier.roleKey, now),
    ).toBeNull();
  });
});

describe("sanitizeProfile", () => {
  it("cleans untrusted input", () => {
    const p = sanitizeProfile({
      fullName: "  Rahul  ",
      yearsExperience: "999",
      targetTitles: "Product Owner, product owner, Product Analyst",
      coreSkills: ["SQL", "", "SQL"],
      needsSponsorship: "yes",
      minScore: -5,
    });
    expect(p.fullName).toBe("Rahul");
    expect(p.yearsExperience).toBe(50);
    expect(p.targetTitles).toEqual(["Product Owner", "Product Analyst"]);
    expect(p.coreSkills).toEqual(["SQL"]);
    expect(p.needsSponsorship).toBe(true);
    expect(p.usOnly).toBe(true);
    expect(p.minScore).toBe(0);
  });
});

describe("suggestFromResume", () => {
  it("finds the name and known skills", () => {
    const s = suggestFromResume("RAHUL MUTHAVARAPU\nAnalyst with SQL, Tableau and Snowflake. Wrote user stories in Jira.");
    expect(s.fullName).toBe("Rahul Muthavarapu");
    expect(s.coreSkills).toEqual(expect.arrayContaining(["SQL", "Tableau", "Snowflake", "user stories"]));
    expect(s.secondarySkills).toContain("Jira");
    expect(s.secondarySkills).not.toContain("R");
  });
});

describe("safeUrl", () => {
  it("only allows http links", () => {
    expect(safeUrl("https://jobs.example.com/1")).toBe("https://jobs.example.com/1");
    expect(safeUrl("javascript:alert(1)")).toBeUndefined();
  });
});
