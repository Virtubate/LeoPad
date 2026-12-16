import { describe, expect, it } from "vitest";
import { EMPTY_APPLICATION_PROFILE, missingAnswers } from "@/lib/profile/application-profile";
import { EMPTY_PROFILE } from "@/lib/profile/profile";
import { checkAddress, toAddressOptions } from "@/lib/profile/address";
import { contactFromResume } from "@/lib/profile/resume";
import { fillFromReading, fillFromResume, prefillApplication, salaryNumber, sectionOfMissing, syncSearchProfile } from "@/lib/profile/settings";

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
      city: "San Diego",
      state: "CA",
      postalCode: "",
    });
    expect(contactFromResume("JANE DOE\nSAN DIEGO, CA 92101 · jane@doe.com")).toMatchObject({ city: "San Diego", state: "CA", postalCode: "92101" });
    // A skill after a comma isn't a home state.
    expect(contactFromResume("Jane Doe\njane@doe.com\nSkills: Tableau, SQL, BI")).toMatchObject({ city: "", state: "" });
  });

  it("leaves fields empty when the resume doesn't have them", () => {
    expect(contactFromResume("Jane Doe\njane@doe.com")).toEqual({ email: "jane@doe.com", phone: "", linkedin: "", github: "", website: "", city: "", state: "", postalCode: "" });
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
      contact: { email: "jane@doe.com", phone: "6195550100", linkedin: "https://linkedin.com/in/jane", github: "", website: "", city: "Austin", state: "TX", postalCode: "" },
    });
    expect(out.contact).toMatchObject({ firstName: "Jane", lastName: "Q Doe", email: "apply@gmail.com", phone: "6195550100", city: "Austin", state: "TX" });
    expect(out.links.linkedin).toBe("https://linkedin.com/in/jane");
  });
});

describe("fillFromReading", () => {
  const reading = {
    readAt: "2026-12-15T00:00:00.000Z",
    location: "San Diego, CA",
    background: {
      ...EMPTY_APPLICATION_PROFILE.background,
      currentTitle: "Senior Business Analyst",
      currentEmployer: "Example Health",
      currentStart: "July 2023",
      yearsExperience: "5",
      education: [{ school: "UC San Diego", degree: "MBA", field: "Business Analytics", startYear: "2018", endYear: "2020" }],
    },
  };

  it("fills the job, years, education and home city the person hasn't typed", () => {
    const out = fillFromReading(app(), reading);
    expect(out.background).toMatchObject({ currentTitle: "Senior Business Analyst", currentEmployer: "Example Health", currentStart: "July 2023", yearsExperience: "5" });
    expect(out.background.education[0].school).toBe("UC San Diego");
    expect(out.contact).toMatchObject({ city: "San Diego", state: "CA" });
  });

  it("keeps what the person typed", () => {
    const a = app();
    a.background.currentTitle = "Product Owner";
    a.background.education = [{ school: "SDSU", degree: "BS", field: "Math", startYear: "", endYear: "" }];
    a.contact.city = "Austin";
    a.contact.state = "TX";
    const out = fillFromReading(a, reading);
    expect(out.background.currentTitle).toBe("Product Owner");
    expect(out.background.currentEmployer).toBe("Example Health");
    expect(out.background.education[0].school).toBe("SDSU");
    expect(out.contact).toMatchObject({ city: "Austin", state: "TX" });
    // A location that isn't "City, ST" is left alone.
    expect(fillFromReading(app(), { ...reading, location: "Remote" }).contact.city).toBe("");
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

describe("checkAddress", () => {
  // What Geoapify's address search returned for these on the dev key.
  const stalmer = { formatted: "7830 Stalmer Street, San Diego, CA 92111, United States of America", housenumber: "7830", street: "Stalmer Street", city: "San Diego", state: "California", state_code: "CA", postcode: "92111", country: "United States", country_code: "us" };
  const sure = { confidence_street_level: 1, confidence_building_level: 1 };
  const typed = { addressLine1: "7830 Stalmer St", city: "San Diego", state: "CA", postalCode: "92111" };

  it("accepts an address that differs only in style, with or without a unit", () => {
    expect(checkAddress(typed, { ...stalmer, rank: sure })).toEqual({ status: "match" });
    expect(checkAddress({ addressLine1: "7830 stalmer street, Apt 4", city: "san diego", state: "California", postalCode: "92111-1234" }, { ...stalmer, rank: sure })).toEqual({ status: "match" });
  });

  it("offers the corrected version for a wrong ZIP or a misspelled street", () => {
    const fixed = { status: "suggest", option: { label: "7830 Stalmer Street, San Diego, CA 92111", addressLine1: "7830 Stalmer Street", city: "San Diego", state: "CA", postalCode: "92111", country: "United States" } };
    expect(checkAddress({ ...typed, postalCode: "92110" }, { ...stalmer, rank: sure })).toEqual(fixed);
    expect(checkAddress({ ...typed, addressLine1: "7830 Stalmr St" }, { ...stalmer, rank: { confidence_street_level: 0.77, confidence_building_level: 0.77 } })).toEqual(fixed);
  });

  it("says so when only the street is known, and keeps the typed street line when correcting the ZIP", () => {
    const noHouse = { ...stalmer, housenumber: "99999", rank: { confidence_street_level: 1, confidence_building_level: 0 } };
    expect(checkAddress({ ...typed, addressLine1: "99999 Stalmer St" }, noHouse)).toEqual({ status: "street", street: "Stalmer Street" });
    expect(checkAddress({ ...typed, addressLine1: "99999 Stalmer St", postalCode: "" }, noHouse)).toMatchObject({ status: "suggest", option: { addressLine1: "99999 Stalmer St", postalCode: "92111" } });
  });

  it("doesn't know an address when the service finds no street", () => {
    expect(checkAddress(typed, undefined)).toEqual({ status: "unknown" });
    expect(checkAddress(typed, { formatted: "Orange County, CA 90000, United States of America", state_code: "CA", postcode: "90000", country_code: "us" })).toEqual({ status: "unknown" });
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
