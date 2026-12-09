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
}

export function jobKey(source: string, board: string, externalId: string): string {
  return `${source}:${board}:${externalId}`;
}
