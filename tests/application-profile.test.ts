import { describe, expect, it, vi } from "vitest";
import {
  DECLINE,
  EMPTY_APPLICATION_PROFILE,
  generalizeLabel,
  missingAnswers,
  questionKey,
  sanitizeApplicationProfile,
  type ApplicationProfile,
} from "@/lib/profile/application-profile";
import { acceptOption, chooseOption, currentRoleStart, degreeOption, disciplineOption, parseMonthYear, resolveAnswer, schoolOption, schoolQueries } from "@/lib/answers/rules";

vi.mock("server-only", () => ({}));
process.env.LEOPAD_ENCRYPTION_KEY = "test-key-that-is-at-least-thirty-two-characters";

function complete(): ApplicationProfile {
  return sanitizeApplicationProfile({
    contact: {
      firstName: "Rahul", lastName: "Muthavarapu", email: "rahul@example.com", phone: "(619) 555-0100",
      city: "San Diego", state: "CA", postalCode: "92101", country: "United States",
    },
    links: { linkedin: "https://www.linkedin.com/in/example" },
    workAuth: { authorizedUS: "yes", visaStatus: "H-1B", sponsorshipNow: "yes", sponsorshipFuture: "yes" },
    preferences: { relocate: "yes", workModes: ["Hybrid", "Remote"], salaryExpectation: "$120,000", earliestStart: "2 weeks after offer" },
    background: {
      currentTitle: "Technical Product Analyst", yearsExperience: "4.5",
      education: [{ school: "State University", degree: "MS", field: "Information Systems" }],
    },
    standard: { heardAbout: "Company careers page", over18: "yes", backgroundCheck: "yes", nonCompete: "no", relativesAtCompany: "no" },
  });
}

describe("sanitizeApplicationProfile", () => {
  it("drops unknown fields and invalid choices", () => {
    const p = sanitizeApplicationProfile({
      contact: { firstName: "  Rahul  ", ssn: "123" },
      workAuth: { authorizedUS: "maybe", visaStatus: "Martian" },
      preferences: { workModes: ["Remote", "Moon"] },
      eeo: { gender: "Robot" },
    });
    expect(p.contact.firstName).toBe("Rahul");
    expect(p.contact).not.toHaveProperty("ssn");
    expect(p.workAuth.authorizedUS).toBe("");
    expect(p.workAuth.visaStatus).toBe("");
    expect(p.preferences.workModes).toEqual(["Remote"]);
    expect(p.eeo.gender).toBe(DECLINE);
  });
});

describe("missingAnswers", () => {
  it("lists everything for an empty profile and nothing for a complete one", () => {
    expect(missingAnswers(EMPTY_APPLICATION_PROFILE)).toContain("LinkedIn URL");
    expect(missingAnswers(complete())).toEqual([]);
  });

  it("rejects a phone number that is too short", () => {
    const p = complete();
    p.contact.phone = "555-0100";
    expect(missingAnswers(p)).toEqual(["Phone"]);
  });
});

describe("resolveAnswer", () => {
  const p = complete();

  it("answers the questions on a real Greenhouse form", () => {
    const yesNo = ["Yes", "No"];
    expect(resolveAnswer({ label: "First Name", options: [] }, p)).toBe("Rahul");
    expect(resolveAnswer({ label: "Preferred First Name", options: [] }, p)).toBe("Rahul");
    expect(resolveAnswer({ label: "LinkedIn Profile", options: [] }, p)).toBe("https://www.linkedin.com/in/example");
    expect(resolveAnswer({ label: "Are you legally authorized to work in the United States?", options: yesNo }, p)).toBe("Yes");
    expect(
      resolveAnswer({ label: "Will you now or at any point in the future require employer visa sponsorship (e.g., H-1B, TN, O-1)?", options: yesNo }, p),
    ).toBe("Yes");
    expect(resolveAnswer({ label: "Location", options: [] }, p)).toBe("San Diego, CA");
  });

  it("tells current and future sponsorship apart", () => {
    const later = { ...p, workAuth: { ...p.workAuth, sponsorshipNow: "no" as const, sponsorshipFuture: "yes" as const } };
    expect(resolveAnswer({ label: "Do you currently require sponsorship?", options: ["Yes", "No"] }, later)).toBe("No");
    expect(resolveAnswer({ label: "Will you require sponsorship in the future?", options: ["Yes", "No"] }, later)).toBe("Yes");
    expect(resolveAnswer({ label: "Will you now or in the future require sponsorship?", options: ["Yes", "No"] }, later)).toBe("Yes");
  });

  it("maps EEO answers onto each form's wording", () => {
    expect(resolveAnswer({ label: "VeteranStatus", options: ["I don't wish to answer", "I am not a protected veteran"] }, p)).toBe(
      "I don't wish to answer",
    );
    expect(resolveAnswer({ label: "Gender", options: ["Male", "Female", "Decline to self-identify"] }, p)).toBe("Decline to self-identify");
  });

  it("returns null for questions the profile doesn't cover, then uses a saved answer", () => {
    const q = { label: "Do you have a Salesforce Administrator certification?", options: ["Yes", "No"] };
    expect(resolveAnswer(q, p)).toBeNull();
    expect(resolveAnswer(q, p, new Map([[questionKey(q.label), "No"]]))).toBe("No");
  });

  it("returns null rather than an unrelated option", () => {
    expect(chooseOption("$120,000", ["$80k-$100k", "$100k-$140k"])).toBeNull();
    expect(resolveAnswer({ label: "Phone", options: [] }, { ...p, contact: { ...p.contact, phone: "" } })).toBeNull();
  });
});

describe("questionKey", () => {
  it("matches the same question worded with different punctuation", () => {
    expect(questionKey("Do you have a Salesforce certification?")).toBe(questionKey("  do you have a salesforce certification "));
  });
});

describe("encryption", () => {
  it("round-trips and detects tampering", async () => {
    const { decrypt, encrypt } = await import("@/lib/core/crypto");
    const sealed = encrypt('{"phone":"(619) 555-0100"}');
    expect(sealed).not.toContain("555");
    expect(decrypt(sealed)).toBe('{"phone":"(619) 555-0100"}');
    expect(encrypt("same")).not.toBe(encrypt("same"));
    const [v, iv, tag, body] = sealed.split(".");
    const flipped = body.slice(0, -2) + (body.endsWith("A") ? "B" : "A") + body.slice(-1);
    expect(() => decrypt([v, iv, tag, flipped].join("."))).toThrow();
  });
});

describe("agreements and company questions", () => {
  it("accepts required terms, notices and policies", () => {
    const p = complete();
    const ask = (label: string, options: string[]) => resolveAnswer({ label, options }, p, new Map(), "Anthropic");
    expect(ask("Agreement to Arbitrate", ["I understand and agree to the terms of the Agreement to Arbitrate set forth above."]))
      .toBe("I understand and agree to the terms of the Agreement to Arbitrate set forth above.");
    expect(ask("Please read the arbitration agreement below", ["I will read the arbitration agreement below."]))
      .toBe("I will read the arbitration agreement below.");
    expect(ask("Please confirm receipt of the above linked Global Data Privacy Notice", ["Confirmed"])).toBe("Confirmed");
    expect(ask("I understand that Coinbase may use AI tools to assist in the application", ["Yes"])).toBe("Yes");
    expect(ask("AI Policy for Application", ["Yes", "No"])).toBe("Yes");
    expect(ask("Do you agree to the terms?", ["I do not agree", "I agree"])).toBe("I agree");
  });

  it("leaves ordinary yes/no questions to the user", () => {
    expect(acceptOption("Have you ever interviewed at Anthropic before?", ["Yes", "No"])).toBeNull();
    expect(acceptOption("Are you a current government official?", ["Yes", "No"])).toBeNull();
    expect(acceptOption("Do you have a Salesforce certification?", ["Yes", "No"])).toBeNull();
    expect(acceptOption("Can you confirm you have 5 years of SQL?", ["Yes", "No"])).toBeNull();
  });

  it("answers office attendance from the work arrangements", () => {
    const label = "Are you open to working in-person in one of our offices 25% of the time?";
    expect(resolveAnswer({ label, options: ["Yes", "No"] }, complete())).toBe("Yes");
    const remoteOnly = complete();
    remoteOnly.preferences.workModes = ["Remote"];
    expect(resolveAnswer({ label, options: ["Yes", "No"] }, remoteOnly)).toBe("No");
  });

  it("answers former employment from the former employers list, only when the company is named", () => {
    const p = complete();
    p.background.formerEmployers = "Coinbase\nSolar Turbines";
    const label = "Have you previously been employed by Coinbase in any capacity?";
    expect(resolveAnswer({ label, options: ["Yes", "No"] }, p, new Map(), "Coinbase")).toBe("Yes");
    expect(resolveAnswer({ label: "Have you previously been employed by Verkada?", options: ["Yes", "No"] }, p, new Map(), "Verkada")).toBe("No");
    expect(resolveAnswer({ label: "Have you worked in a fast-paced team before?", options: ["Yes", "No"] }, p, new Map(), "Verkada")).toBeNull();
  });

  it("uses the saved answer when the profile's answer fits none of the choices", () => {
    const q = { label: "How did you hear about this job?", options: ["Career Page", "LinkedIn", "Indeed"] };
    const p = complete();
    p.standard.heardAbout = "Company careers page";
    expect(resolveAnswer(q, p, new Map([[questionKey(q.label), "LinkedIn"]]))).toBe("LinkedIn");
    expect(resolveAnswer(q, p)).toBeNull();
  });

  it("reuses an answer given for one company at another", () => {
    const general = generalizeLabel("Have you ever interviewed at Anthropic before?", "Anthropic");
    expect(general).toBe("Have you ever interviewed at [Company] before?");
    const saved = new Map([[questionKey(general), "No"]]);
    expect(resolveAnswer({ label: "Have you ever interviewed at Coinbase before?", options: ["Yes", "No"] }, complete(), saved, "Coinbase")).toBe("No");
    expect(generalizeLabel("Why Coinbase's mission?", "Coinbase")).toBe("Why [Company]'s mission?");
    expect(generalizeLabel("Do you use Lambdas?", "Lambda")).toBe("Do you use Lambdas?");
  });
});

describe("signed answer links", () => {
  it("accepts its own token and rejects a changed one", async () => {
    const { signValue, verifySigned } = await import("@/lib/core/crypto");
    const id = "3f2b8c1e-9d4a-4c7b-8e2f-1a2b3c4d5e6f";
    const token = signValue(id);
    expect(verifySigned(token)).toBe(id);
    expect(verifySigned(token.replace("3f2b", "4f2b"))).toBeNull();
    expect(verifySigned(`${id}.${"a".repeat(32)}`)).toBeNull();
    expect(verifySigned(id)).toBeNull();
  });
});

describe("employment and education sections", () => {
  it("reads month and year", () => {
    expect(parseMonthYear("July 2025")).toEqual({ month: "July", year: "2025" });
    expect(parseMonthYear("Sept. 2021")).toEqual({ month: "September", year: "2021" });
    expect(parseMonthYear("07/2025")).toEqual({ month: "July", year: "2025" });
    expect(parseMonthYear("2025-03")).toEqual({ month: "March", year: "2025" });
    expect(parseMonthYear("soon")).toBeNull();
  });
  it("finds when the current job began in the resume", () => {
    expect(currentRoleStart("Analyst, Finance Systems July 2025 to Present\nIntern Jan 2023 - Jun 2023")).toEqual({ month: "July", year: "2025" });
    expect(currentRoleStart("Analyst Jan 2020 - Dec 2022")).toBeNull();
  });
  it("maps degrees and disciplines onto the form's choices", () => {
    const degrees = ["Associate's Degree", "Bachelor's Degree", "Master of Business Administration (M.B.A.)", "Master's Degree", "Doctor of Philosophy (Ph.D.)"];
    expect(degreeOption("MBA", degrees)).toBe("Master of Business Administration (M.B.A.)");
    expect(degreeOption("M.S.", degrees)).toBe("Master's Degree");
    expect(degreeOption("B.Tech", degrees)).toBe("Bachelor's Degree");
    const disciplines = ["Accounting", "Business", "Business Administration", "Computer Science", "Information Systems", "Other"];
    expect(disciplineOption("Management Sciences", disciplines, "MBA")).toBe("Business Administration");
    expect(disciplineOption("Management Sciences", disciplines, "MS")).toBe("Other");
    expect(disciplineOption("Computer Science", disciplines)).toBe("Computer Science");
    expect(disciplineOption("Management Information Systems", disciplines)).toBe("Other");
    expect(disciplineOption("Information System", disciplines)).toBe("Information Systems");
  });
  it("finds the school the way a prefix search lists it", () => {
    const ucs = ["University of California - Berkeley", "University of California - Riverside", "University of California - San Diego"];
    expect(schoolQueries("UC Riverside")).toEqual(["UC Riverside", "University of California", "UC"]);
    expect(schoolOption("UC Riverside", ucs)).toBe("University of California - Riverside");
    expect(schoolOption("UC San Diego", ucs)).toBe("University of California - San Diego");
    expect(schoolOption("Stanford University", ucs)).toBeNull();
  });
  it("doesn't treat a past job's start date as the earliest start date", () => {
    expect(resolveAnswer({ label: "Start date year", options: [] }, complete())).toBeNull();
    expect(resolveAnswer({ label: "Earliest start date", options: [] }, complete())).toBe("2 weeks after offer");
  });
});
