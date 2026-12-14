import { describe, expect, it } from "vitest";
import { EMPTY_APPLICATION_PROFILE, missingAnswers } from "@/lib/profile/application-profile";
import { EMPTY_PROFILE } from "@/lib/profile/profile";
import { toAddressOptions } from "@/lib/profile/address";
import { contactFromResume } from "@/lib/profile/resume";
import { fillFromResume, prefillApplication, salaryNumber, sectionOfMissing, syncSearchProfile } from "@/lib/profile/settings";

const app = () => structuredClone(EMPTY_APPLICATION_PROFILE);

describe("syncSearchProfile", () => {
  it("takes name, years, sponsorship, remote and target pay from the one place they are entered", () => {
    const a = app();
    a.contact.firstName = "Jane";
    a.contact.lastName = "Doe";
    a.background.yearsExperience = "4.5";
    a.workAuth.sponsorshipNow = "no";
    a.workAuth.sponsorshipFuture = "yes";
    a.preferences.workModes = ["Hybrid"];
    a.preferences.salaryExpectation = "$150,000";
    const s = syncSearchProfile({ ...EMPTY_PROFILE, fullName: "Old", remoteOk: true }, a);
    expect(s).toMatchObject({ fullName: "Jane Doe", yearsExperience: 4.5, needsSponsorship: true, remoteOk: false, salaryMax: 150000 });
  });

  it("keeps search values when the application side is still empty", () => {
    const s = syncSearchProfile({ ...EMPTY_PROFILE, fullName: "Jane Doe", yearsExperience: 3, salaryMax: 90000 }, app());
    expect(s).toMatchObject({ fullName: "Jane Doe", yearsExperience: 3, salaryMax: 90000, needsSponsorship: false, remoteOk: true });
  });
});

describe("salaryNumber", () => {
  it("reads common ways of writing pay", () => {
    expect(salaryNumber("$150,000")).toBe(150000);
    expect(salaryNumber("150k")).toBe(150000);
    expect(salaryNumber("140000 - 160000")).toBe(140000);
    expect(salaryNumber("Negotiable")).toBeNull();
    expect(salaryNumber("45")).toBeNull();
  });
});

describe("prefillApplication", () => {
  it("starts the application profile from the search profile", () => {
    const p = prefillApplication({ ...EMPTY_PROFILE, fullName: "Jane Q Doe", yearsExperience: 4, needsSponsorship: true, salaryMax: 120000 });
    expect(p.contact).toMatchObject({ firstName: "Jane", lastName: "Q Doe" });
    expect(p.workAuth).toMatchObject({ sponsorshipNow: "yes", sponsorshipFuture: "yes" });
    expect(p.preferences.salaryExpectation).toBe("$120,000");
  });
});

describe("contactFromResume", () => {
  it("pulls email, phone and links from the resume header", () => {
    const text = "RAHUL M\nProduct Analyst\nSan Diego, CA | (951) 313-7090 | rahul@gmail.com | linkedin.com/in/rahul-m | github.com/rahulm | rahulm.com\nEXPERIENCE";
    expect(contactFromResume(text)).toEqual({
      email: "rahul@gmail.com",
      phone: "(951) 313-7090",
      linkedin: "https://linkedin.com/in/rahul-m",
      github: "https://github.com/rahulm",
      website: "https://rahulm.com",
    });
  });

  it("leaves fields empty when the resume doesn't have them", () => {
    expect(contactFromResume("Jane Doe\njane@doe.com")).toEqual({ email: "jane@doe.com", phone: "", linkedin: "", github: "", website: "" });
  });
});

describe("fillFromResume", () => {
  it("fills only empty fields", () => {
    const a = app();
    a.contact.email = "apply@gmail.com";
    const out = fillFromResume(a, {
      fullName: "Jane Q Doe",
      coreSkills: [],
      secondarySkills: [],
      contact: { email: "jane@doe.com", phone: "6195550100", linkedin: "https://linkedin.com/in/jane", github: "", website: "" },
    });
    expect(out.contact).toMatchObject({ firstName: "Jane", lastName: "Q Doe", email: "apply@gmail.com", phone: "6195550100" });
    expect(out.links.linkedin).toBe("https://linkedin.com/in/jane");
  });
});

describe("toAddressOptions", () => {
  it("maps Geoapify results to form fields", () => {
    const [o] = toAddressOptions([
      { formatted: "7830 Stalmer St, San Diego, CA 92111, United States of America", housenumber: "7830", street: "Stalmer St", city: "San Diego", state: "California", state_code: "ca", postcode: "92111", country: "United States", country_code: "us" },
      { formatted: "Somewhere" },
    ]);
    expect(o).toEqual({ label: "7830 Stalmer St, San Diego, CA 92111, United States of America", addressLine1: "7830 Stalmer St", city: "San Diego", state: "CA", postalCode: "92111", country: "United States" });
    expect(toAddressOptions([{ formatted: "Somewhere" }])).toEqual([]);
  });
});

describe("sectionOfMissing", () => {
  it("puts every required answer in a settings section", () => {
    const sections = missingAnswers(app()).map(sectionOfMissing);
    expect(sections).toContain("eligibility");
    expect(sections).toContain("preferences");
    expect(sections).toContain("answers");
    expect(sectionOfMissing("Salary expectation")).toBe("preferences");
    expect(sectionOfMissing("Needs sponsorship now")).toBe("eligibility");
    expect(sectionOfMissing("Phone")).toBe("profile");
  });
});
