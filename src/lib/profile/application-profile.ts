export type YesNo = "" | "yes" | "no";

export const VISA_STATUSES = [
  "US citizen",
  "Green card holder",
  "H-1B",
  "F-1 OPT",
  "F-1 STEM OPT",
  "H-4 EAD",
  "L-1",
  "TN",
  "O-1",
  "Other",
] as const;

export const WORK_MODES = ["On-site", "Hybrid", "Remote"] as const;

export const DECLINE = "I don't wish to answer";

export const EEO_OPTIONS = {
  gender: [DECLINE, "Male", "Female", "Non-binary"],
  hispanicLatino: [DECLINE, "Yes", "No"],
  race: [
    DECLINE,
    "American Indian or Alaska Native",
    "Asian",
    "Black or African American",
    "Native Hawaiian or Other Pacific Islander",
    "White",
    "Two or more races",
  ],
  veteran: [DECLINE, "I am not a protected veteran", "I identify as one or more of the classifications of a protected veteran"],
  disability: [DECLINE, "No, I do not have a disability", "Yes, I have a disability (or previously had a disability)"],
} as const;

export interface Education {
  school: string;
  degree: string;
  field: string;
  startYear: string;
  endYear: string;
}

export interface ApplicationProfile {
  contact: {
    firstName: string;
    lastName: string;
    preferredFirstName: string;
    email: string;
    phone: string;
    addressLine1: string;
    addressLine2: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  links: { linkedin: string; website: string; github: string };
  workAuth: {
    authorizedUS: YesNo;
    visaStatus: string;
    sponsorshipNow: YesNo;
    sponsorshipFuture: YesNo;
    details: string;
  };
  preferences: {
    relocate: YesNo;
    relocationNotes: string;
    workModes: string[];
    salaryExpectation: string;
    earliestStart: string;
    noticePeriod: string;
  };
  background: {
    currentEmployer: string;
    currentTitle: string;
    yearsExperience: string;
    education: Education[];
    formerEmployers: string;
    /** When the current job began, e.g. "July 2025"; read from the resume when empty. */
    currentStart: string;
    /** In the candidate's words: what drives them, strengths, working style. Used for AI-written answers. */
    about: string;
  };
  standard: {
    heardAbout: string;
    over18: YesNo;
    backgroundCheck: YesNo;
    nonCompete: YesNo;
    relativesAtCompany: YesNo;
  };
  eeo: { gender: string; hispanicLatino: string; race: string; veteran: string; disability: string };
  documents: { tailorResume: boolean; coverLetter: boolean };
}

export const EMPTY_APPLICATION_PROFILE: ApplicationProfile = {
  contact: {
    firstName: "", lastName: "", preferredFirstName: "", email: "", phone: "",
    addressLine1: "", addressLine2: "", city: "", state: "", postalCode: "", country: "United States",
  },
  links: { linkedin: "", website: "", github: "" },
  workAuth: { authorizedUS: "", visaStatus: "", sponsorshipNow: "", sponsorshipFuture: "", details: "" },
  preferences: { relocate: "", relocationNotes: "", workModes: [], salaryExpectation: "", earliestStart: "", noticePeriod: "" },
  background: { currentEmployer: "", currentTitle: "", yearsExperience: "", education: [], formerEmployers: "", currentStart: "", about: "" },
  standard: { heardAbout: "Company careers page", over18: "", backgroundCheck: "", nonCompete: "", relativesAtCompany: "" },
  eeo: { gender: DECLINE, hispanicLatino: DECLINE, race: DECLINE, veteran: DECLINE, disability: DECLINE },
  documents: { tailorResume: true, coverLetter: false },
};

type Section = Record<string, unknown>;

function str(value: unknown, max = 300): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function yesNo(value: unknown): YesNo {
  return value === "yes" || value === "no" ? value : "";
}

function oneOf(value: unknown, options: readonly string[], fallback: string): string {
  return typeof value === "string" && options.includes(value) ? value : fallback;
}

function section(raw: unknown): Section {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Section) : {};
}

/** Keeps only known fields with the right types and sizes; everything else is dropped. */
export function sanitizeApplicationProfile(raw: unknown): ApplicationProfile {
  const r = section(raw);
  const c = section(r.contact);
  const l = section(r.links);
  const w = section(r.workAuth);
  const p = section(r.preferences);
  const b = section(r.background);
  const s = section(r.standard);
  const e = section(r.eeo);
  const d = section(r.documents);
  const education = Array.isArray(b.education) ? b.education.slice(0, 6).map(section) : [];
  return {
    contact: {
      firstName: str(c.firstName, 80),
      lastName: str(c.lastName, 80),
      preferredFirstName: str(c.preferredFirstName, 80),
      email: str(c.email, 254),
      phone: str(c.phone, 40),
      addressLine1: str(c.addressLine1, 200),
      addressLine2: str(c.addressLine2, 200),
      city: str(c.city, 100),
      state: str(c.state, 100),
      postalCode: str(c.postalCode, 20),
      country: str(c.country, 100),
    },
    links: { linkedin: str(l.linkedin, 300), website: str(l.website, 300), github: str(l.github, 300) },
    workAuth: {
      authorizedUS: yesNo(w.authorizedUS),
      visaStatus: oneOf(w.visaStatus, VISA_STATUSES, ""),
      sponsorshipNow: yesNo(w.sponsorshipNow),
      sponsorshipFuture: yesNo(w.sponsorshipFuture),
      details: str(w.details, 500),
    },
    preferences: {
      relocate: yesNo(p.relocate),
      relocationNotes: str(p.relocationNotes, 300),
      workModes: Array.isArray(p.workModes) ? WORK_MODES.filter((m) => (p.workModes as unknown[]).includes(m)) : [],
      salaryExpectation: str(p.salaryExpectation, 100),
      earliestStart: str(p.earliestStart, 100),
      noticePeriod: str(p.noticePeriod, 100),
    },
    background: {
      currentEmployer: str(b.currentEmployer, 150),
      currentTitle: str(b.currentTitle, 150),
      yearsExperience: str(b.yearsExperience, 10),
      education: education
        .map((ed) => ({
          school: str(ed.school, 150),
          degree: str(ed.degree, 150),
          field: str(ed.field, 150),
          startYear: str(ed.startYear, 4),
          endYear: str(ed.endYear, 4),
        }))
        .filter((ed) => ed.school || ed.degree),
      formerEmployers: str(b.formerEmployers, 1000),
      currentStart: str(b.currentStart, 30),
      about: str(b.about, 2000),
    },
    standard: {
      heardAbout: str(s.heardAbout, 100),
      over18: yesNo(s.over18),
      backgroundCheck: yesNo(s.backgroundCheck),
      nonCompete: yesNo(s.nonCompete),
      relativesAtCompany: yesNo(s.relativesAtCompany),
    },
    eeo: {
      gender: oneOf(e.gender, EEO_OPTIONS.gender, DECLINE),
      hispanicLatino: oneOf(e.hispanicLatino, EEO_OPTIONS.hispanicLatino, DECLINE),
      race: oneOf(e.race, EEO_OPTIONS.race, DECLINE),
      veteran: oneOf(e.veteran, EEO_OPTIONS.veteran, DECLINE),
      disability: oneOf(e.disability, EEO_OPTIONS.disability, DECLINE),
    },
    documents: { tailorResume: d.tailorResume !== false, coverLetter: d.coverLetter === true },
  };
}

/** Labels of the answers auto-apply cannot work without. Empty means the profile is complete. */
export function missingAnswers(p: ApplicationProfile): string[] {
  const checks: [boolean, string][] = [
    [!!p.contact.firstName, "First name"],
    [!!p.contact.lastName, "Last name"],
    [/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.contact.email), "Email"],
    [p.contact.phone.replace(/\D/g, "").length >= 10, "Phone"],
    [!!p.contact.city, "City"],
    [!!p.contact.state, "State"],
    [!!p.contact.postalCode, "ZIP code"],
    [/linkedin\.com\//i.test(p.links.linkedin), "LinkedIn URL"],
    [!!p.workAuth.authorizedUS, "Authorized to work in the US"],
    [!!p.workAuth.visaStatus, "Current work status"],
    [!!p.workAuth.sponsorshipNow, "Needs sponsorship now"],
    [!!p.workAuth.sponsorshipFuture, "Needs sponsorship in the future"],
    [!!p.preferences.relocate, "Willing to relocate"],
    [p.preferences.workModes.length > 0, "Work arrangements"],
    [!!p.preferences.salaryExpectation, "Salary expectation"],
    [!!p.preferences.earliestStart, "Earliest start date"],
    [!!p.background.currentTitle, "Current title"],
    [!!p.background.yearsExperience, "Years of experience"],
    [p.background.education.length > 0, "Education"],
    [!!p.standard.over18, "18 or older"],
    [!!p.standard.backgroundCheck, "Background check"],
    [!!p.standard.nonCompete, "Non-compete"],
    [!!p.standard.relativesAtCompany, "Relatives at the company"],
  ];
  return checks.filter(([ok]) => !ok).map(([, label]) => label);
}

/** A question as forms word it, reduced to a key so the same question matches across companies. */
/**
 * The question with the employer's name replaced by "[Company]", so "Have you interviewed at
 * Anthropic before?" and the same question from Coinbase share one answer.
 */
export function generalizeLabel(label: string, company?: string | null): string {
  const name = company?.trim();
  if (!name || name.length < 2) return label;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return label.replace(new RegExp(`(?<![A-Za-z0-9])${escaped}(?:'s)?(?![A-Za-z0-9])`, "gi"), (m) => (m.endsWith("'s") ? "[Company]'s" : "[Company]"));
}

export function questionKey(label: string): string {
  return label
    .toLowerCase()
    .replace(/<[^>]+>/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(please|kindly|the|a|an|your|you|do|are|is)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}
