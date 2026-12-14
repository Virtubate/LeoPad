export interface Job {
  key: string;
  source: string;
  board: string;
  company: string;
  externalId: string;
  title: string;
  url: string;
  applyUrl: string;
  location: string;
  description: string;
  remote: boolean;
  department: string;
  postedAt: Date | null;
  compensation: string;
}

export type Sponsorship = "yes" | "likely" | "no" | "unknown";

export interface Match {
  job: Job;
  score: number;
  titleScore: number;
  skillScore: number;
  seniorityScore: number;
  matchedSkills: string[];
  sponsorship: Sponsorship;
  notes: string[];
  locations: string[];
  postingCount: number;
  /** Yearly pay range the posting states, if any. */
  salary: { min: number; max: number } | null;
}

export interface SearchProfile {
  fullName: string;
  yearsExperience: number;
  targetTitles: string[];
  coreSkills: string[];
  secondarySkills: string[];
  excludeTitleTerms: string[];
  needsSponsorship: boolean;
  usOnly: boolean;
  preferredLocations: string[];
  remoteOk: boolean;
  maxPostedDays: number;
  minScore: number;
  /** Yearly USD; 0 when not set. Jobs whose stated pay tops out below the minimum are dropped. */
  salaryMin: number;
  /** Yearly USD the user hopes for; jobs whose range reaches it rank a little higher. */
  salaryMax: number;
}

export function jobKey(source: string, board: string, externalId: string): string {
  return `${source}:${board}:${externalId}`;
}
