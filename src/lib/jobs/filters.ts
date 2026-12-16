import { startsWord } from "@/lib/core/words";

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
  /** Also hide jobs that don't state the years of experience they ask for. */
  yearsStated: boolean;
  /** Also hide jobs that don't list pay. */
  payListed: boolean;
  /** Only jobs known to sponsor visas. */
  sponsorsOnly: boolean;
  /** Only titles containing one of these words or phrases. */
  titleWords: string[];
  /** Hide titles containing any of these. */
  hideTitleWords: string[];
  /** Only these companies. */
  companies: string[];
  /** Hide these companies. */
  hideCompanies: string[];
  /** Only jobs posted in the last this many days; null for any time. */
  postedWithin: number | null;
}

export const NO_FILTERS: JobFilters = {
  where: [], levels: [], maxYears: null, workplaces: [], minPay: 0, yearsStated: false, payListed: false, sponsorsOnly: false,
  titleWords: [], hideTitleWords: [], companies: [], hideCompanies: [], postedWithin: null,
};

export const POSTED_WITHIN = [1, 3, 7, 14, 30] as const;

/** The Jobs page view the user left: filters, fit, sort, tab. Kept in a cookie so the page renders with it. */
export interface SavedJobsView {
  filters: JobFilters;
  fitFilter: "any" | "good" | "strong";
  sort: "fit" | "newest";
  view: "review" | "saved" | "all";
  newOnly: boolean;
}

export const JOBS_VIEW_COOKIE = "leopad_jobs_view";

export const DEFAULT_JOBS_VIEW: SavedJobsView = { filters: NO_FILTERS, fitFilter: "any", sort: "fit", view: "review", newOnly: false };

/** The saved view from the cookie's value, with anything missing or malformed set to the default. */
export function readJobsView(raw: string | undefined): SavedJobsView {
  let r: Record<string, unknown> = {};
  try {
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object") r = parsed;
  } catch {
    // A damaged cookie falls back to the default view.
  }
  const pick = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);
  return {
    filters: readFilters(r.filters),
    fitFilter: pick(r.fitFilter, ["any", "good", "strong"], "any"),
    sort: pick(r.sort, ["fit", "newest"], "fit"),
    view: pick(r.view, ["review", "saved", "all"], "review"),
    newOnly: r.newOnly === true,
  };
}

/** Filters saved by an older version of the page, with anything missing or malformed reset. */
export function readFilters(raw: unknown): JobFilters {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 60)).slice(0, 30) : []);
  return {
    where: strings(r.where),
    levels: strings(r.levels).filter((l): l is Level => (LEVELS as readonly string[]).includes(l)),
    maxYears: typeof r.maxYears === "number" ? r.maxYears : null,
    workplaces: strings(r.workplaces).filter((w): w is Workplace => (WORKPLACES as readonly string[]).includes(w)),
    minPay: typeof r.minPay === "number" ? r.minPay : 0,
    yearsStated: r.yearsStated === true,
    payListed: r.payListed === true,
    sponsorsOnly: r.sponsorsOnly === true,
    titleWords: strings(r.titleWords),
    hideTitleWords: strings(r.hideTitleWords),
    companies: strings(r.companies),
    hideCompanies: strings(r.hideCompanies),
    postedWithin: (POSTED_WITHIN as readonly unknown[]).includes(r.postedWithin) ? (r.postedWithin as number) : null,
  };
}

export interface Filterable {
  title: string;
  company: string;
  postedAt: string | null;
  locations: string[];
  remote: boolean;
  years: number | null;
  pay: { min: number; max: number } | null;
  sponsorship: string;
}

/**
 * Whether a job passes the Jobs page filters. Jobs that don't state years or pay are kept unless
 * `yearsStated` or `payListed` is on, as on most job boards, because many good postings leave them out.
 * A job with no posting date doesn't pass "posted within", since it can't be shown to be recent.
 */
export function passesFilters(job: Filterable, f: JobFilters, now = Date.now()): boolean {
  const title = job.title.toLowerCase();
  const has = (words: string[]) => words.some((w) => title.includes(w.toLowerCase()));
  if (f.titleWords.length && !has(f.titleWords)) return false;
  if (has(f.hideTitleWords)) return false;
  const company = job.company.toLowerCase();
  const listed = (names: string[]) => names.some((n) => n.toLowerCase() === company);
  if (f.companies.length && !listed(f.companies)) return false;
  if (listed(f.hideCompanies)) return false;
  if (f.postedWithin !== null && !(job.postedAt && now - new Date(job.postedAt).getTime() <= f.postedWithin * 86_400_000)) return false;
  if (f.where.length) {
    // By the start of a word, so "San" finds San Diego and San Francisco but not Kansas.
    const text = job.locations.join(" | ");
    if (!f.where.some((w) => startsWord(text, w))) return false;
  }
  if (f.levels.length && !f.levels.includes(jobLevel(job.title))) return false;
  if (f.maxYears !== null && (job.years === null ? f.yearsStated : job.years > f.maxYears)) return false;
  if (f.workplaces.length && !f.workplaces.includes(jobWorkplace(job.locations, job.remote))) return false;
  if (f.payListed && !job.pay) return false;
  if (f.minPay > 0 && job.pay && job.pay.max < f.minPay) return false;
  if (f.sponsorsOnly && job.sponsorship !== "yes" && job.sponsorship !== "likely") return false;
  return true;
}

export function activeFilterCount(f: JobFilters): number {
  return [
    f.where.length > 0, f.levels.length > 0, f.maxYears !== null, f.workplaces.length > 0, f.minPay > 0 || f.payListed, f.sponsorsOnly,
    f.titleWords.length > 0 || f.hideTitleWords.length > 0, f.companies.length > 0 || f.hideCompanies.length > 0, f.postedWithin !== null,
  ].filter(Boolean).length;
}

/** The companies with the most jobs, for the Company filter. */
export function topCompanies(jobs: { company: string }[], limit = 400): string[] {
  const counts = new Map<string, number>();
  for (const j of jobs) counts.set(j.company, (counts.get(j.company) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([c]) => c);
}

/** The cities or states among the jobs, most common first, for the Where menu. */
export function topPlaces(jobs: { locations: string[] }[], limit = 400): string[] {
  const counts = new Map<string, number>();
  for (const j of jobs) {
    const seen = new Set<string>();
    for (const loc of j.locations) {
      const city = loc.split(/[,;(]/)[0].replace(/\b(office|hq|hybrid|remote)\b/gi, "").replace(/^[A-Z]{2}-[A-Z]{2}-/, "").replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9.)]+$/g, "");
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
