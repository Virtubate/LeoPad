import type { ChatMessage } from "./openrouter";
import { containsTerm, normalize } from "./text";

/** One line of a resume: a bullet or a plain line, optionally starting with a bold "Lead:" phrase. */
export interface ResumeEntry {
  lead: string;
  text: string;
  date: string;
  bullet: boolean;
}

/** A job or a degree: title and dates on one line, then a subtitle (company, school, place), then its lines. */
export interface ResumeRole {
  title: string;
  dates: string;
  subtitle: string;
  entries: ResumeEntry[];
}

export interface ResumeSection {
  title: string;
  paragraphs: string[];
  entries: ResumeEntry[];
  roles: ResumeRole[];
}

/**
 * The candidate's own resume with its sections, lines and wording kept, reordered for one job.
 * Version 1 documents (rewritten by the model) are no longer produced.
 */
export interface TailoredDocument {
  version: 2;
  header: { name: string; tagline: string; contact: string };
  sections: ResumeSection[];
  coverLetter: string;
  changes: string[];
}

export interface TailorInput {
  resumeText: string;
  fullName: string;
  focusRole: string;
  job: { title: string; company: string; description: string };
}

const MAX_JOB_CHARS = 12_000;
const MAX_RESUME_CHARS = 20_000;

export function buildMessages(input: TailorInput): ChatMessage[] {
  const system = [
    "You prepare a candidate's own resume for one job application, and write a short cover letter.",
    "",
    "The resume: keep the candidate's words. Recruiters reject resumes that read as AI-written.",
    "- Copy every piece of text exactly as it appears in the resume, word for word. Only join lines that were wrapped and fix spacing.",
    "- Never reword, shorten, merge, summarize or add anything. Never add employers, titles, dates, degrees, skills, tools or numbers.",
    "- Keep every section, in the resume's order, and every job and degree, in the resume's order.",
    "- Within each job, put the lines most relevant to this posting and the focus role first. You may leave out at most one line per job, and only if it has nothing to do with the posting.",
    "- Within skill groups and lists of lines (such as projects or solutions), put the most relevant first.",
    "- A line that starts with a short phrase followed by a colon (\"Order to Cash (O2C): Redesigned ...\") has that phrase as its lead, without the colon.",
    "- Leave out the name, the tagline under the name and the contact line; they are added separately.",
    "",
    "The cover letter: write it the way the candidate would, in plain, correct English.",
    "- 180 to 250 words, three or four short paragraphs. Start with \"Dear Hiring Team,\" and end with \"Sincerely,\" and the candidate's name on the next line.",
    "- Name two or three specific things the posting asks for and answer each with a specific fact from the resume, using the resume's numbers exactly.",
    "- Short, direct sentences. No dashes used as punctuation, no lists, no exclamation marks.",
    "- None of these: excited, thrilled, passionate, eager, delighted, leverage, proven track record, dynamic, synergy, fast-paced, cutting-edge, seamless, robust, spearheaded, I am confident, perfect fit, unique blend, deeply, resonate.",
    "- Only claim what the resume supports, and don't point out tools or skills the candidate lacks.",
    "",
    "Reply with one JSON object and nothing else:",
    '{"sections": [{"title": string, "paragraphs": string[], "entries": [Entry], "roles": [{"title": string, "dates": string, "subtitle": string, "entries": [Entry]}]}],',
    ' "coverLetter": string (paragraphs separated by blank lines), "changes": string[] (2-4 short notes on what you moved up and why)}',
    'Entry is {"lead": string, "text": string, "date": string, "bullet": boolean}: "date" is a year or date printed at the end of the line (certifications), "bullet" is whether the resume shows it as a bullet.',
    "Use paragraphs for prose (a summary), entries for skill groups and plain lists, roles for jobs and degrees. Leave unused keys as empty arrays.",
  ].join("\n");
  const user = [
    `Focus role: ${input.focusRole}`,
    `Candidate name: ${input.fullName || "(not given)"}`,
    "",
    `Job: ${input.job.title} at ${input.job.company}`,
    "Job description:",
    input.job.description.slice(0, MAX_JOB_CHARS),
    "",
    "Candidate resume (copy its text exactly):",
    input.resumeText.slice(0, MAX_RESUME_CHARS),
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

function str(value: unknown, max = 2000): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function list<T>(value: unknown, max: number, read: (v: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, max)
    .map((v) => (v && typeof v === "object" ? read(v as Record<string, unknown>) : null))
    .filter((v): v is T => v !== null);
}

function entry(v: Record<string, unknown>): ResumeEntry | null {
  const text = str(v.text, 1500);
  const lead = str(v.lead, 120).replace(/:$/, "");
  return text || lead ? { lead, text, date: str(v.date, 40), bullet: v.bullet === true } : null;
}

/** Parses the model's reply, or returns null if it isn't usable. Wording is checked separately by keepVerbatim. */
export function parseTailoredDocument(reply: string): TailoredDocument | null {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(reply.slice(start, end + 1));
  } catch {
    return null;
  }
  const sections = list(raw.sections, 15, (s) => {
    const section: ResumeSection = {
      title: str(s.title, 120),
      paragraphs: Array.isArray(s.paragraphs) ? s.paragraphs.map((p) => str(p, 3000)).filter(Boolean).slice(0, 5) : [],
      entries: list(s.entries, 40, entry),
      roles: list(s.roles, 15, (r) => {
        const title = str(r.title, 200);
        const entries = list(r.entries, 15, entry);
        // The model sometimes marks one line of a bulleted job as plain.
        const bulleted = entries.filter((e) => e.bullet).length * 2 >= entries.length;
        return title ? { title, dates: str(r.dates, 60), subtitle: str(r.subtitle, 300), entries: entries.map((e) => ({ ...e, bullet: bulleted })) } : null;
      }),
    };
    return section.title && (section.paragraphs.length || section.entries.length || section.roles.length) ? section : null;
  });
  if (!sections.some((s) => s.roles.length)) return null;
  return {
    version: 2,
    header: { name: "", tagline: "", contact: "" },
    sections,
    coverLetter: typeof raw.coverLetter === "string" ? plainLetter(raw.coverLetter.slice(0, 4000)) : "",
    changes: Array.isArray(raw.changes) ? raw.changes.map((c) => str(c, 300)).filter(Boolean).slice(0, 6) : [],
  };
}

/** Dashes as punctuation are the most common tell of machine-written text. */
function plainLetter(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*[—–]\s*/g, ", ").replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

/** Letters and digits only, so line wrapping, spacing, quotes and bullets don't matter when comparing. */
function squash(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Removes anything the model reworded instead of copying from the resume, and returns how many
 * pieces were removed. A document missing most of the resume is not usable (null).
 */
export function keepVerbatim(doc: TailoredDocument, resumeText: string): { doc: TailoredDocument; removed: number } | null {
  const source = squash(resumeText);
  const found = (text: string) => !text || source.includes(squash(text));
  let kept = 0;
  let removed = 0;
  const check = (ok: boolean) => (ok ? kept++ : removed++, ok);
  const entries = (list: ResumeEntry[]) => list.filter((e) => check(found(e.lead) && found(e.text) && found(e.date)));
  const sections = doc.sections
    .map((s) => ({
      title: s.title,
      paragraphs: s.paragraphs.filter((p) => check(found(p))),
      entries: entries(s.entries),
      roles: s.roles
        .filter((r) => check(found(r.title) && found(r.dates) && found(r.subtitle)))
        .map((r) => ({ ...r, entries: entries(r.entries) })),
    }))
    .filter((s) => s.paragraphs.length || s.entries.length || s.roles.length);
  if (kept === 0 || removed > kept / 4) return null;
  return { doc: { ...doc, sections }, removed };
}

const CONTACT = /@|\+?\d[\d\s().-]{7,}\d|linkedin\.com|github\.com|https?:\/\//i;

/** The name, the line under it and the contact line, taken from the resume as written. */
export function resumeHeader(resumeText: string, fullName: string): TailoredDocument["header"] {
  const lines = resumeText.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6);
  const contactAt = lines.findIndex((l) => CONTACT.test(l));
  if (contactAt < 1) return { name: fullName, tagline: "", contact: contactAt === 0 ? lines[0] : "" };
  return { name: lines[0], tagline: lines.slice(1, contactAt).join(" "), contact: lines[contactAt] };
}

/** All the text in a document, for checks that look across it. */
export function documentText(doc: TailoredDocument): string {
  const e = (x: ResumeEntry) => [x.lead, x.text, x.date];
  return [
    doc.header.tagline,
    doc.coverLetter,
    ...doc.sections.flatMap((s) => [s.title, ...s.paragraphs, ...s.entries.flatMap(e), ...s.roles.flatMap((r) => [r.title, r.dates, r.subtitle, ...r.entries.flatMap(e)])]),
  ].join(" ");
}

/**
 * Numbers in the tailored text that never appear in the resume. Each one is a claim the
 * candidate can't back up, so the page shows them for review.
 */
export function unverifiedNumbers(doc: TailoredDocument, resumeText: string): string[] {
  const source = new Set(resumeText.match(/\d[\d,.]*/g)?.map(cleanNumber) ?? []);
  const found = documentText(doc).match(/\d[\d,.]*/g)?.map(cleanNumber) ?? [];
  return [...new Set(found.filter((n) => n && !source.has(n)))];
}

function cleanNumber(n: string): string {
  return n.replace(/[.,]+$/, "").replace(/,/g, "");
}

/**
 * Without an AI key (local development), keeps the resume's lines and puts the ones that
 * mention the job's terms first. Nothing is reworded.
 */
export function sampleTailoring(input: TailorInput, skills: string[]): TailoredDocument {
  const jobText = normalize(`${input.job.title} ${input.job.description}`);
  const relevant = skills.filter((s) => containsTerm(jobText, s));
  const lines = input.resumeText
    .split("\n")
    .map((l) => l.replace(/^[•●\-\s]+/, "").trim())
    .filter((l) => l.length > 40 && l.length < 400);
  const scored = lines
    .map((line) => ({ line, hits: relevant.filter((s) => containsTerm(normalize(line), s)).length }))
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 8);
  return {
    version: 2,
    header: { name: "", tagline: "", contact: "" },
    sections: [
      {
        title: "Most relevant lines",
        paragraphs: [],
        entries: [],
        roles: [{ title: "From your resume", dates: "", subtitle: "", entries: scored.map((s) => ({ lead: "", text: s.line, date: "", bullet: true })) }],
      },
    ],
    coverLetter: "",
    changes: [`Matched ${relevant.length} of your skills to the posting.`, "Add an OpenRouter key to tailor the full resume."],
  };
}

/** Documents saved before version 2 can't be shown in the new layout. */
export function isCurrentDocument(content: unknown): content is TailoredDocument {
  return Boolean(content && typeof content === "object" && (content as { version?: number }).version === 2);
}
