import type { SearchProfile } from "@/lib/core/types";

export const DEFAULT_EXCLUDE_TITLE_TERMS = [
  "engineer", "engineering", "scientist", "intern", "internship", "sales", "account executive", "recruiter",
  "designer", "counsel", "attorney", "marketing", "director", "principal", "staff",
];

export const EMPTY_PROFILE: SearchProfile = {
  fullName: "",
  yearsExperience: 0,
  targetTitles: [],
  coreSkills: [],
  secondarySkills: [],
  excludeTitleTerms: DEFAULT_EXCLUDE_TITLE_TERMS,
  needsSponsorship: false,
  usOnly: true,
  preferredLocations: [],
  remoteOk: true,
  maxPostedDays: 30,
  minScore: 45,
  salaryMin: 0,
  salaryMax: 0,
};

const LIMITS = { listItems: 80, itemLength: 80, name: 120 };

function cleanList(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,\n]/) : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const text = String(item).trim().slice(0, LIMITS.itemLength);
    const key = text.toLowerCase();
    if (text && !seen.has(key)) {
      seen.add(key);
      out.push(text);
    }
    if (out.length >= LIMITS.listItems) break;
  }
  return out;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
}

/** Turns untrusted form input into a valid profile. */
export function sanitizeProfile(input: Record<string, unknown>): SearchProfile {
  return {
    fullName: String(input.fullName ?? "").trim().slice(0, LIMITS.name),
    yearsExperience: clampNumber(input.yearsExperience, 0, 50, 0),
    targetTitles: cleanList(input.targetTitles),
    coreSkills: cleanList(input.coreSkills),
    secondarySkills: cleanList(input.secondarySkills),
    excludeTitleTerms: cleanList(input.excludeTitleTerms),
    needsSponsorship: Boolean(input.needsSponsorship),
    usOnly: input.usOnly === undefined ? true : Boolean(input.usOnly),
    preferredLocations: cleanList(input.preferredLocations),
    remoteOk: Boolean(input.remoteOk),
    maxPostedDays: clampNumber(input.maxPostedDays, 1, 365, 30),
    minScore: clampNumber(input.minScore, 0, 100, 45),
    salaryMin: Math.round(clampNumber(input.salaryMin, 0, 2_000_000, 0)),
    salaryMax: Math.round(clampNumber(input.salaryMax, 0, 2_000_000, 0)),
  };
}

export function isProfileReady(profile: SearchProfile | null): profile is SearchProfile {
  return Boolean(profile && profile.targetTitles.length > 0 && profile.coreSkills.length > 0);
}
