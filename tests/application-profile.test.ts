import { describe, expect, it, vi } from "vitest";
import {
  DECLINE,
  EMPTY_APPLICATION_PROFILE,
  missingAnswers,
  questionKey,
  sanitizeApplicationProfile,
  type ApplicationProfile,
} from "@/lib/application-profile";
import { chooseOption, resolveAnswer } from "@/lib/answers";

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
    const { decrypt, encrypt } = await import("@/lib/crypto");
    const sealed = encrypt('{"phone":"(619) 555-0100"}');
    expect(sealed).not.toContain("555");
    expect(decrypt(sealed)).toBe('{"phone":"(619) 555-0100"}');
    expect(encrypt("same")).not.toBe(encrypt("same"));
    const [v, iv, tag, body] = sealed.split(".");
    const flipped = body.slice(0, -2) + (body.endsWith("A") ? "B" : "A") + body.slice(-1);
    expect(() => decrypt([v, iv, tag, flipped].join("."))).toThrow();
  });
});
