export const LEVELS = ["Intern", "Entry level", "Mid level", "Senior", "Lead / Staff", "Manager"] as const;
export type Level = (typeof LEVELS)[number];

export const WORKPLACES = ["Remote", "Hybrid", "On-site"] as const;
export type Workplace = (typeof WORKPLACES)[number];

/** The seniority a job title signals; titles with no signal count as mid level. */
export function jobLevel(title: string): Level {
  const t = title.toLowerCase();
  if (/\bintern(ship)?\b|\bco-?op\b/.test(t)) return "Intern";
  if (/\b(director|head of|vp|vice president|manager|mgr)\b/.test(t) && !/\bproduct manager\b|\bprogram manager\b|\bproject manager\b|\baccount manager\b/.test(t)) return "Manager";
  if (/\b(staff|principal|lead|distinguished)\b/.test(t)) return "Lead / Staff";
  if (/\b(senior|sr\.?)\b|\b(iii|iv)\b/.test(t)) return "Senior";
  if (/\b(junior|jr\.?|entry|associate|new grad|graduate|early career)\b|\b(i)\s*$/.test(t)) return "Entry level";
  return "Mid level";
}

/** Remote, hybrid or on-site, from the posting's remote flag and location text. */
export function jobWorkplace(locations: string[], remote: boolean): Workplace {
  const text = locations.join(" ").toLowerCase();
  if (/hybrid/.test(text)) return "Hybrid";
  if (remote || /remote|anywhere/.test(text)) return "Remote";
  return "On-site";
}

export interface JobFilters {
  where: string[];
  levels: Level[];
  maxYears: number | null;
  workplaces: Workplace[];
  minPay: number;
  sponsorsOnly: boolean;
}

export const NO_FILTERS: JobFilters = { where: [], levels: [], maxYears: null, workplaces: [], minPay: 0, sponsorsOnly: false };

export interface Filterable {
  title: string;
  locations: string[];
  remote: boolean;
  years: number | null;
  pay: { min: number; max: number } | null;
  sponsorship: string;
}

/**
 * Whether a job passes the Jobs page filters. Jobs that don't state years or pay are kept, as on
 * most job boards, because many good postings leave them out.
 */
export function passesFilters(job: Filterable, f: JobFilters): boolean {
  if (f.where.length) {
    const text = job.locations.join(" ").toLowerCase();
    if (!f.where.some((w) => text.includes(w.toLowerCase()))) return false;
  }
  if (f.levels.length && !f.levels.includes(jobLevel(job.title))) return false;
  if (f.maxYears !== null && job.years !== null && job.years > f.maxYears) return false;
  if (f.workplaces.length && !f.workplaces.includes(jobWorkplace(job.locations, job.remote))) return false;
  if (f.minPay > 0 && job.pay && job.pay.max < f.minPay) return false;
  if (f.sponsorsOnly && job.sponsorship === "no") return false;
  return true;
}

export function activeFilterCount(f: JobFilters): number {
  return [f.where.length > 0, f.levels.length > 0, f.maxYears !== null, f.workplaces.length > 0, f.minPay > 0, f.sponsorsOnly].filter(Boolean).length;
}

/** The most common cities or states among the jobs, for the Where menu. */
export function topPlaces(jobs: { locations: string[] }[], limit = 12): string[] {
  const counts = new Map<string, number>();
  for (const j of jobs) {
    const seen = new Set<string>();
    for (const loc of j.locations) {
      const city = loc.split(/[,;(]/)[0].replace(/\b(office|hq|hybrid|remote)\b/gi, "").replace(/^[A-Z]{2}-[A-Z]{2}-/, "").trim();
      if (city.length > 1 && !seen.has(city)) {
        seen.add(city);
        counts.set(city, (counts.get(city) ?? 0) + 1);
      }
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([c]) => c);
}

/** How long ago a job was posted, in the coarse terms job boards use: "Today", "3 days ago", "2 weeks ago". */
export function postedAgo(postedAt: string | null, now = new Date()): string {
  if (!postedAt) return "";
  const days = Math.floor((now.getTime() - new Date(postedAt).getTime()) / 86_400_000);
  if (Number.isNaN(days)) return "";
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}
