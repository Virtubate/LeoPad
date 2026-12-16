import { EMPTY_APPLICATION_PROFILE, type ApplicationProfile } from "./application-profile";
import type { ResumeSuggestions } from "./resume";
import type { SearchProfile } from "@/lib/core/types";

/**
 * Facts that both matching and form filling need are entered once, on the application side,
 * and copied into the search profile here, so the two can never disagree.
 */
export function syncSearchProfile(search: SearchProfile, app: ApplicationProfile): SearchProfile {
  const name = [app.contact.firstName, app.contact.lastName].map((s) => s.trim()).filter(Boolean).join(" ");
  const years = Number.parseFloat(app.background.yearsExperience);
  const target = salaryNumber(app.preferences.salaryExpectation);
  return {
    ...search,
    fullName: name || search.fullName,
    yearsExperience: Number.isFinite(years) ? Math.min(Math.max(years, 0), 50) : search.yearsExperience,
    needsSponsorship: app.workAuth.sponsorshipNow === "yes" || app.workAuth.sponsorshipFuture === "yes",
    remoteOk: app.preferences.workModes.length === 0 || app.preferences.workModes.includes("Remote"),
    salaryMax: target ?? search.salaryMax,
  };
}

/** "$150,000", "150k" or "150000-170000" as a yearly number (the first one), or null. */
export function salaryNumber(text: string): number | null {
  const m = text.replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*(k)?/i);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] ? 1000 : 1);
  return n >= 10_000 && n <= 2_000_000 ? Math.round(n) : null;
}

/** A first application profile, filled from what the search profile already knows. */
export function prefillApplication(search: SearchProfile | null): ApplicationProfile {
  const p = structuredClone(EMPTY_APPLICATION_PROFILE);
  if (!search) return p;
  const [first = "", ...rest] = search.fullName.split(/\s+/).filter(Boolean);
  p.contact.firstName = first;
  p.contact.lastName = rest.join(" ");
  if (search.yearsExperience > 0) p.background.yearsExperience = String(search.yearsExperience);
  if (search.needsSponsorship) {
    p.workAuth.sponsorshipNow = "yes";
    p.workAuth.sponsorshipFuture = "yes";
  }
  if (search.remoteOk) p.preferences.workModes = ["Remote"];
  if (search.salaryMax > 0) p.preferences.salaryExpectation = `$${search.salaryMax.toLocaleString("en-US")}`;
  return p;
}

/** Fills empty name, contact and link fields from a freshly read resume; never overwrites answers. */
export function fillFromResume<T extends ApplicationProfile>(app: T, s: ResumeSuggestions): T {
  const [first = "", ...rest] = s.fullName.split(/\s+/).filter(Boolean);
  const keep = (current: string, found: string) => current || found;
  return {
    ...app,
    contact: {
      ...app.contact,
      firstName: keep(app.contact.firstName, first),
      lastName: keep(app.contact.lastName, rest.join(" ")),
      email: keep(app.contact.email, s.contact.email),
      phone: keep(app.contact.phone, s.contact.phone),
      city: keep(app.contact.city, s.contact.city),
      state: keep(app.contact.state, s.contact.state),
      postalCode: keep(app.contact.postalCode, s.contact.postalCode),
    },
    links: {
      ...app.links,
      linkedin: keep(app.links.linkedin, s.contact.linkedin),
      github: keep(app.links.github, s.contact.github),
      website: keep(app.links.website, s.contact.website),
    },
  };
}

/** What the AI's reading of the resume offers for the answers: the current job, years, education and home city. */
export interface ResumeReading {
  readAt: string;
  background: ApplicationProfile["background"];
  location: string;
}

/** Fills the answers the person hasn't given yet from the AI's reading of their resume; what they typed stays. */
export function fillFromReading<T extends ApplicationProfile>(app: T, reading: ResumeReading): T {
  const keep = (current: string, found: string) => current || found;
  const bg = app.background;
  const found = reading.background;
  const [city = "", state = ""] = reading.location.split(",").map((s) => s.trim());
  const home = !app.contact.city && !app.contact.state && /^[A-Z]{2}$/.test(state) ? { city, state } : {};
  return {
    ...app,
    contact: { ...app.contact, ...home },
    background: {
      ...bg,
      currentTitle: keep(bg.currentTitle, found.currentTitle),
      currentEmployer: keep(bg.currentEmployer, found.currentEmployer),
      currentStart: keep(bg.currentStart, found.currentStart),
      formerEmployers: keep(bg.formerEmployers, found.formerEmployers),
      yearsExperience: keep(bg.yearsExperience, found.yearsExperience),
      education: bg.education.some((e) => e.school.trim()) ? bg.education : found.education.length ? found.education : bg.education,
    },
  };
}

export const SECTIONS = [
  { id: "profile", label: "Profile", hint: "Resume, contact, experience" },
  { id: "resume", label: "Resume details", hint: "Jobs, education, skills" },
  { id: "eligibility", label: "Work eligibility", hint: "Authorization and sponsorship" },
  { id: "preferences", label: "Job preferences", hint: "Roles, places, pay" },
  { id: "auto-apply", label: "Auto-apply", hint: "Schedule, documents, email" },
  { id: "answers", label: "Answers", hint: "Questions from forms" },
  // Shown to the admin only.
  { id: "admin", label: "Admin", hint: "People, limits, usage" },
] as const;
export type SectionId = (typeof SECTIONS)[number]["id"];

/** Which settings section each required answer lives in, for the counts beside the section names. */
export function sectionOfMissing(label: string): SectionId {
  if (/authorized|work status|sponsorship/i.test(label)) return "eligibility";
  if (/salary|start|relocat|work arrangement/i.test(label)) return "preferences";
  if (/18|background check|non-compete|relatives|heard/i.test(label)) return "answers";
  return "profile";
}
