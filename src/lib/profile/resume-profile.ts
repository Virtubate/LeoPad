import type { ApplicationProfile } from "./application-profile";
import { extractJsonObject, type ChatMessage } from "@/lib/ai/openrouter";

export interface WorkEntry {
  title: string;
  company: string;
  location: string;
  /** "YYYY-MM", or "" when the resume gives no date. */
  start: string;
  /** "YYYY-MM", "present", or "". */
  end: string;
  bullets: string[];
}

export interface EducationEntry {
  school: string;
  degree: string;
  field: string;
  startYear: string;
  endYear: string;
}

export interface SkillGroup {
  name: string;
  items: string[];
}

export interface Certification {
  name: string;
  issuer: string;
  year: string;
}

export interface Project {
  name: string;
  description: string;
}

/** Everything the resume says, in structured form. Read by the AI, reviewed and edited by the user. */
export interface ResumeProfile {
  summary: string;
  location: string;
  experience: WorkEntry[];
  education: EducationEntry[];
  skills: SkillGroup[];
  certifications: Certification[];
  projects: Project[];
}

export const EMPTY_RESUME_PROFILE: ResumeProfile = { summary: "", location: "", experience: [], education: [], skills: [], certifications: [], projects: [] };

const MAX_RESUME_CHARS = 16_000;

export function buildResumeProfileMessages(resumeText: string): ChatMessage[] {
  const system = [
    "You turn a resume into structured data. Copy what the resume says; never add, guess or improve anything.",
    "- experience: every job, internship and contract role, most recent first. Titles and company names exactly as written. When a line names both an employer and a client (\"People Integra, deployed at Solar Turbines\"), the company is the employer and the client goes in location after the place.",
    "- Dates as \"YYYY-MM\". A year alone becomes \"YYYY-01\". \"Present\" or \"Current\" becomes \"present\". Leave a date empty when the resume has none.",
    "- bullets: the role's bullet points, word for word, without the bullet characters.",
    "- education: degrees and schools, with years as \"YYYY\".",
    "- skills: the resume's own skill groups and their items; one group named \"Skills\" when it has no groups.",
    "- certifications, projects: only when the resume lists them.",
    "- summary: the resume's summary paragraph word for word, or \"\" when it has none. location: the candidate's city and state from the header.",
    "Reply with one JSON object and nothing else:",
    '{"summary": string, "location": string, "experience": [{"title": string, "company": string, "location": string, "start": string, "end": string, "bullets": string[]}],',
    ' "education": [{"school": string, "degree": string, "field": string, "startYear": string, "endYear": string}], "skills": [{"name": string, "items": string[]}],',
    ' "certifications": [{"name": string, "issuer": string, "year": string}], "projects": [{"name": string, "description": string}]}',
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: resumeText.slice(0, MAX_RESUME_CHARS) },
  ];
}

const str = (v: unknown, max = 300) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const arr = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object") : [];
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

function month(v: unknown): string {
  const s = str(v, 20).toLowerCase();
  if (/^(present|current|now)$/.test(s)) return "present";
  const m = s.match(/^(\d{4})(?:-(\d{1,2}))?/);
  if (!m) return "";
  const mm = Math.min(Math.max(Number(m[2] ?? 1), 1), 12);
  return `${m[1]}-${String(mm).padStart(2, "0")}`;
}

const year = (v: unknown) => str(v, 10).match(/\d{4}/)?.[0] ?? "";

/**
 * Validates the model's reply against the resume itself: jobs whose title or company isn't in the
 * resume are dropped, so nothing invented reaches the profile. Null when the reply isn't usable.
 */
export function parseResumeProfile(reply: string, resumeText: string): ResumeProfile | null {
  const raw = extractJsonObject(reply);
  if (!raw) return null;
  const profile = sanitizeResumeProfile(raw, resumeText);
  return profile.experience.length || profile.education.length ? profile : null;
}

/** Cleans a resume profile from the AI or the user's edits. With `resumeText`, drops what the resume doesn't say. */
export function sanitizeResumeProfile(raw: Record<string, unknown>, resumeText?: string): ResumeProfile {
  const source = resumeText ? squash(resumeText) : null;
  const inResume = (s: string) => !s || source === null || source.includes(squash(s));
  const experience = arr(raw.experience)
    .slice(0, 20)
    .map((e): WorkEntry => ({
      title: str(e.title, 150),
      company: str(e.company, 150),
      location: str(e.location, 150),
      start: month(e.start),
      end: month(e.end),
      bullets: (Array.isArray(e.bullets) ? e.bullets : []).map((b) => str(b, 1000).replace(/^[•●▪◦*-]\s*/, "")).filter(Boolean).slice(0, 20),
    }))
    .filter((e) => (e.title || e.company) && inResume(e.title) && inResume(e.company));
  const education = arr(raw.education)
    .slice(0, 8)
    .map((e): EducationEntry => ({ school: str(e.school, 150), degree: str(e.degree, 150), field: str(e.field, 150), startYear: year(e.startYear), endYear: year(e.endYear) }))
    .filter((e) => e.school && inResume(e.school));
  const skills = arr(raw.skills)
    .slice(0, 15)
    .map((g): SkillGroup => ({ name: str(g.name, 80) || "Skills", items: (Array.isArray(g.items) ? g.items : []).map((i) => str(i, 80)).filter(Boolean).slice(0, 40) }))
    .filter((g) => g.items.length);
  const certifications = arr(raw.certifications)
    .slice(0, 15)
    .map((c): Certification => ({ name: str(c.name, 200), issuer: str(c.issuer, 120), year: year(c.year) }))
    .filter((c) => c.name && inResume(c.name));
  const projects = arr(raw.projects)
    .slice(0, 15)
    .map((p): Project => ({ name: str(p.name, 150), description: str(p.description, 1000) }))
    .filter((p) => p.name);
  return { summary: str(raw.summary, 2000), location: str(raw.location, 120), experience, education, skills, certifications, projects };
}

/** Months since year 0 for a "YYYY-MM" date; "present" is `now`. */
function monthIndex(date: string, now: Date): number | null {
  if (date === "present") return now.getFullYear() * 12 + now.getMonth();
  const m = date.match(/^(\d{4})-(\d{2})$/);
  return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null;
}

/**
 * Years of professional experience across the whole work history, with overlapping roles counted
 * once, rounded down to the half year. Null when no role has usable dates.
 */
export function yearsOfExperience(experience: WorkEntry[], now = new Date()): number | null {
  const spans = experience
    .map((e) => [monthIndex(e.start, now), monthIndex(e.end || e.start, now)] as const)
    .filter((s): s is readonly [number, number] => s[0] !== null && s[1] !== null && s[1] >= s[0])
    .map(([a, b]) => [a, b + 1] as [number, number])
    .sort((x, y) => x[0] - y[0]);
  if (!spans.length) return null;
  let months = 0;
  let [start, end] = spans[0];
  for (const [a, b] of spans.slice(1)) {
    if (a <= end) end = Math.max(end, b);
    else {
      months += end - start;
      [start, end] = [a, b];
    }
  }
  months += end - start;
  return Math.floor((months / 12) * 2) / 2;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2025-07" as "July 2025". */
export function monthYear(date: string): string {
  const m = date.match(/^(\d{4})-(\d{2})$/);
  return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
}

/**
 * Fills the application profile from the resume: current job, former employers and education only
 * where they're empty, and years of experience always, calculated from the work history.
 */
export function applyResumeProfile(app: ApplicationProfile, resume: ResumeProfile, now = new Date()): ApplicationProfile {
  const current = resume.experience.find((e) => e.end === "present") ?? resume.experience[0];
  const years = yearsOfExperience(resume.experience, now);
  const bg = app.background;
  const former = [...new Set(resume.experience.filter((e) => e !== current).map((e) => e.company).filter(Boolean))];
  return {
    ...app,
    background: {
      ...bg,
      currentTitle: bg.currentTitle || current?.title || "",
      currentEmployer: bg.currentEmployer || current?.company || "",
      currentStart: bg.currentStart || (current ? monthYear(current.start) : ""),
      formerEmployers: bg.formerEmployers || former.join(", "),
      yearsExperience: years !== null ? String(years) : bg.yearsExperience,
      education: bg.education.some((e) => e.school.trim())
        ? bg.education
        : resume.education.map((e) => ({ school: e.school, degree: e.degree, field: e.field, startYear: e.startYear, endYear: e.endYear })),
    },
  };
}
