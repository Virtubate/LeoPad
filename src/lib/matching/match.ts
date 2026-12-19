import { formatSalary, salaryRange } from "@/lib/jobs/salary";
import { sponsorshipSignal } from "@/lib/jobs/sponsorship";
import { containsTerm, normalize } from "@/lib/core/text";
import type { Job, Match, SearchProfile } from "@/lib/core/types";

const TITLE_WEIGHT = 40;
const SKILL_WEIGHT = 45;
const SENIORITY_WEIGHT = 15;
// Weighted skill hits needed for a full skill score (core skills count double).
const SKILL_SATURATION = 18;
const STALE_PENALTY = 5;
const PREFERRED_LOCATION_BONUS = 3;
const SALARY_TARGET_BONUS = 3;

const TITLE_NOISE = new Set(["sr", "senior", "jr", "junior", "i", "ii", "iii", "iv", "&", "and", "of", "the", "-", "/", "lead"]);
const TOO_SENIOR = /\b(principal|staff|director|head of|vp|vice president|chief|distinguished)\b/i;
const YEARS = /(\d{1,2})\s*\+?\s*(?:-|to|–)?\s*(?:\d{1,2}\s*)?\+?\s*years?/gi;

const US_STATES = [
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida",
  "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine",
  "maryland", "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska",
  "nevada", "ohio", "oklahoma", "oregon", "pennsylvania", "tennessee", "texas", "utah", "vermont", "virginia",
  "washington", "wisconsin", "wyoming", "new hampshire", "new jersey", "new mexico", "new york",
  "north carolina", "north dakota", "rhode island", "south carolina", "south dakota", "west virginia",
  "district of columbia",
];
const US_ABBREVS = new Set([
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA",
  "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC", "ND", "OH", "OK",
  "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY", "DC",
]);
// Abbreviations that are also common English words, so only trusted after a comma at the end.
const AMBIGUOUS_ABBREVS = new Set(["IN", "OR", "ME", "HI"]);
const STATE_ABBREV_ANYWHERE = new RegExp(
  `(?:,|\\s|^)(?:${[...US_ABBREVS].filter((a) => !AMBIGUOUS_ABBREVS.has(a)).join("|")})\\b`,
);
const US_CITIES = [
  "san francisco", "san jose", "san diego", "los angeles", "seattle", "bellevue", "new york", "nyc", "boston",
  "austin", "chicago", "denver", "atlanta", "dallas", "houston", "miami", "portland", "palo alto",
  "mountain view", "menlo park", "sunnyvale", "redwood city", "oakland", "irvine", "salt lake city", "phoenix",
  "pittsburgh", "philadelphia", "washington dc", "raleigh", "nashville", "san mateo", "frisco",
];
const US_MARKERS = ["united states", "usa", "u s", "us remote", "remote us", "remote usa", "north america", "americas"];

const wordRegexCache = new Map<string, RegExp>();
function hasWord(text: string, word: string): boolean {
  let re = wordRegexCache.get(word);
  if (!re) {
    re = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    wordRegexCache.set(word, re);
  }
  return re.test(text);
}

function titleTokens(title: string): Set<string> {
  return new Set(normalize(title).replace(/\//g, " ").split(" ").filter((t) => t && !TITLE_NOISE.has(t)));
}

export function titleScore(title: string, targets: string[]): number {
  const jobTokens = titleTokens(title);
  if (jobTokens.size === 0) return 0;
  let best = 0;
  for (const target of targets) {
    const targetTokens = titleTokens(target);
    if (targetTokens.size === 0) continue;
    let overlap = 0;
    for (const t of targetTokens) if (jobTokens.has(t)) overlap++;
    best = Math.max(best, 0.7 * (overlap / targetTokens.size) + 0.3 * (overlap / jobTokens.size));
  }
  return best;
}

function isUsPart(part: string): boolean | null {
  const lowered = normalize(part);
  if (!lowered) return null;
  if (US_MARKERS.some((m) => hasWord(lowered, m))) return true;
  if (US_STATES.some((s) => hasWord(lowered, s))) return true;
  const trailing = part.trim().match(/,\s*([A-Z]{2})\s*$/);
  if (trailing) return US_ABBREVS.has(trailing[1]);
  if (STATE_ABBREV_ANYWHERE.test(part)) return true;
  if (US_CITIES.some((c) => lowered.includes(c))) return true;
  if (["remote", "anywhere", "remote anywhere", "hybrid"].includes(lowered)) return null;
  return false;
}

/** True if any listed location is in the US, false if all are elsewhere, null if it can't tell. */
export function isUsLocation(location: string): boolean | null {
  const verdicts = (location || "")
    .split(/[;|•]/)
    .filter((p) => p.trim())
    .map(isUsPart);
  if (verdicts.some((v) => v === true)) return true;
  if (verdicts.length > 0 && verdicts.every((v) => v === false)) return false;
  return null;
}

export function requiredYears(description: string): number | null {
  const found: number[] = [];
  for (const m of description.matchAll(YEARS)) {
    const end = (m.index ?? 0) + m[0].length;
    const context = description.slice(end, end + 60).toLowerCase();
    if (context.includes("experience") || context.slice(0, 4).includes("of ")) {
      const years = parseInt(m[1], 10);
      if (years > 0 && years <= 20) found.push(years);
    }
  }
  return found.length ? Math.min(...found) : null;
}

/** Cheap checks that need only the title and location, run before descriptions are loaded. */
export function filterReason(job: Pick<Job, "title" | "location" | "remote">, profile: SearchProfile): string | null {
  const title = normalize(job.title);
  for (const term of profile.excludeTitleTerms) {
    if (containsTerm(title, term)) return `title contains "${term}"`;
  }
  if (profile.usOnly) {
    const us = isUsLocation(job.location);
    if (us === false) return "location outside the US";
    if (us === null && !(profile.remoteOk && job.remote) && job.location) return "location unclear";
  }
  return null;
}

export function scoreJob(job: Job, profile: SearchProfile, now: Date = new Date()): Match {
  const notes: string[] = [];
  let stalePenalty = 0;
  if (job.postedAt && profile.maxPostedDays) {
    const ageDays = Math.floor((now.getTime() - job.postedAt.getTime()) / 86_400_000);
    // Old postings are often still open, so they are ranked lower rather than dropped.
    if (ageDays > profile.maxPostedDays) {
      stalePenalty = STALE_PENALTY;
      notes.push(`posted ${ageDays} days ago`);
    }
  }

  const t = titleScore(job.title, profile.targetTitles);
  const haystack = normalize(`${job.title} ${job.description}`);
  const coreHits = profile.coreSkills.filter((s) => containsTerm(haystack, s));
  const secondaryHits = profile.secondarySkills.filter((s) => containsTerm(haystack, s));
  const s = Math.min((2 * coreHits.length + secondaryHits.length) / SKILL_SATURATION, 1);

  let seniority = 1;
  if (TOO_SENIOR.test(job.title)) {
    seniority -= 0.7;
    notes.push("title is above your level");
  }
  const years = requiredYears(job.description);
  if (years !== null && years > profile.yearsExperience + 2) {
    seniority -= 0.5;
    notes.push(`asks for ${years}+ years`);
  }
  seniority = Math.max(seniority, 0);

  const sponsorship = sponsorshipSignal(job.description);
  if (sponsorship === "no") notes.push("posting says no visa sponsorship");

  let total = TITLE_WEIGHT * t + SKILL_WEIGHT * s + SENIORITY_WEIGHT * seniority - stalePenalty;
  const location = normalize(job.location);
  if (profile.preferredLocations.some((loc) => normalize(loc) && location.includes(normalize(loc)))) {
    total += PREFERRED_LOCATION_BONUS;
    notes.push("preferred location");
  }
  const salary = salaryRange(job.compensation, job.description);
  if (salary && !job.compensation) notes.push(`pays ${formatSalary(salary.min)}–${formatSalary(salary.max)}`);
  if (salary && profile.salaryMax > 0 && salary.max >= profile.salaryMax) {
    total += SALARY_TARGET_BONUS;
    notes.push("reaches your target pay");
  }

  return {
    job,
    score: Math.round(Math.min(Math.max(total, 0), 100) * 10) / 10,
    titleScore: Math.round(t * 100) / 100,
    skillScore: Math.round(s * 100) / 100,
    seniorityScore: Math.round(seniority * 100) / 100,
    matchedSkills: [...coreHits, ...secondaryHits],
    sponsorship,
    notes,
    locations: job.location ? [job.location] : [],
    postingCount: 1,
    salary,
  };
}

export interface Filtered {
  job: Pick<Job, "key" | "title" | "company">;
  reason: string;
}

/** Scores each job for this person and drops the ones their filters rule out. Postings of the same role are not merged yet. */
export function scoreJobs(jobs: Job[], profile: SearchProfile, now: Date = new Date()) {
  const matches: Match[] = [];
  const filtered: Filtered[] = [];
  for (const job of jobs) {
    const reason = filterReason(job, profile);
    if (reason) {
      filtered.push({ job, reason });
      continue;
    }
    const match = scoreJob(job, profile, now);
    if (profile.needsSponsorship && match.sponsorship === "no") {
      filtered.push({ job, reason: "posting says no visa sponsorship" });
      continue;
    }
    if (profile.salaryMin > 0 && match.salary && match.salary.max < profile.salaryMin) {
      filtered.push({ job, reason: `pays up to ${formatSalary(match.salary.max)}, below your ${formatSalary(profile.salaryMin)} minimum` });
      continue;
    }
    if (match.score < profile.minScore) {
      filtered.push({ job, reason: `score ${match.score} below ${profile.minScore}` });
      continue;
    }
    matches.push(match);
  }
  return { matches, filtered };
}

export function rankJobs(jobs: Job[], profile: SearchProfile, now: Date = new Date()) {
  const { matches, filtered } = scoreJobs(jobs, profile, now);
  const merged = mergeDuplicatePostings(matches);
  merged.sort((a, b) => b.score - a.score);
  return { matches: merged, filtered };
}

export function roleKey(company: string, title: string): string {
  return `${company.toLowerCase()}|${normalize(title)}`;
}

/** Companies often post one role once per city; keep the best one and list every location. */
export function mergeDuplicatePostings(matches: Match[]): Match[] {
  const groups = new Map<string, Match[]>();
  for (const m of matches) {
    const key = roleKey(m.job.company, m.job.title);
    const group = groups.get(key);
    if (group) group.push(m);
    else groups.set(key, [m]);
  }
  const merged: Match[] = [];
  for (const group of groups.values()) {
    const best = group.reduce((a, b) => (b.score > a.score ? b : a));
    if (group.length > 1) {
      best.locations = [...new Set(group.map((m) => m.job.location).filter(Boolean))];
      best.postingCount = group.length;
      best.notes = [...best.notes, `${group.length} postings`];
    }
    merged.push(best);
  }
  return merged;
}
