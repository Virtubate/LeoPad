import type { ChatMessage } from "@/lib/ai/openrouter";
import { containsTerm, normalize } from "@/lib/core/text";

/** One line of a resume: a bullet or a plain line, optionally starting with a bold "Lead:" phrase. */
export interface ResumeEntry {
  lead: string;
  text: string;
  date: string;
  bullet: boolean;
  /** The resume's original line when this one was reworded for the job. */
  from?: string;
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

/** One wording change made for the job, shown to the user next to the application. */
export interface TailorEdit {
  where: string;
  before: string;
  after: string;
}

/**
 * The candidate's own resume and layout for one job: the most relevant lines first, a tagline and
 * summary aimed at the job, and a few bullets reworded in the posting's terms (listed in `edits`).
 * Version 1 documents (fully rewritten by the model) are no longer produced.
 */
export interface TailoredDocument {
  version: 2;
  header: { name: string; tagline: string; contact: string };
  sections: ResumeSection[];
  coverLetter: string;
  changes: string[];
  edits?: TailorEdit[];
  /** The posting's key terms the resume backs, and whether the tailored resume uses each one. */
  keywords?: PostingKeyword[];
  /** Important terms in the posting the resume doesn't show; never written into the resume. */
  missing?: string[];
}

export interface PostingKeyword {
  term: string;
  covered: boolean;
}

/** Most bullets reworded per resume; the rest stay word for word so it still reads as the candidate's. */
export const MAX_REWORDED = 10;

/** Stock phrases that make a cover letter read as a form letter. */
export const LETTER_CLICHES = [
  "i am applying", "i am writing", "i'm writing", "i'm applying", "your posting", "the posting", "this posting",
  "the role asks", "you also want", "you want someone", "you need someone", "thank you for your time",
  "thank you for considering", "i would welcome", "i look forward", "hit the ground running", "i believe",
  "aligns with", "align with", "a great fit", "make an impact", "add value",
];

/** Words that make writing read as machine-made. Rewordings and cover letters must avoid them. */
export const BANNED_WORDS = [
  "excited", "thrilled", "passionate", "eager", "delighted", "leverage", "leveraged", "leveraging", "proven track record",
  "dynamic", "synergy", "fast-paced", "cutting-edge", "seamless", "seamlessly", "robust", "spearheaded", "i am confident",
  "perfect fit", "unique blend", "deeply", "resonate", "utilize", "utilized", "streamlined", "orchestrated", "pivotal",
  "meticulous", "showcasing", "adept", "holistic", "innovative", "transformative", "empower", "foster", "fostered",
];

export interface TailorInput {
  resumeText: string;
  fullName: string;
  focusRole: string;
  job: { title: string; company: string; description: string };
}

const MAX_JOB_CHARS = 12_000;
const MAX_RESUME_CHARS = 20_000;

export function buildMessages(input: TailorInput): ChatMessage[] {
  const company = input.job.company || "Hiring";
  const system = [
    "You tailor a candidate's own resume for one job application, and write their cover letter.",
    "The goal: a recruiter, and the applicant tracking system that screens for the posting's terms, can see at a glance that this person has done this job's work, described in the posting's own words. Everything must stay true to the resume.",
    "",
    "What you change:",
    "- The tagline (the short line under the name): rewrite it for this job in the same style and about the same length, using the posting's words for roles, skills and domains the resume shows.",
    "- The summary paragraph, if the resume has one: write it fresh for this job; don't reuse the original's sentences. Open with how the candidate's background meets the core need of this role, then give the two or three results from the resume that matter most here (with their numbers), then the tools and domains the posting names that the resume shows. Same voice as the original (if it has no \"I\", don't add one), at most a fifth longer than the original, only facts and numbers from the resume.",
    `- Reword 6 to ${MAX_REWORDED} bullets in total (fewer only if the posting and resume share little work), choosing the ones where the posting's terms describe work the candidate actually did. Lead with what this job cares about, and use the posting's exact words for that same work, since screening software matches exact phrases. Keep every fact, tool, number and result of the original; add nothing new; keep about the same length; start with a verb in the same tense as the original. For each reworded bullet, put the original line, copied exactly, in "from".`,
    "- Order: within each job put the lines most relevant to this posting and the focus role first; you may leave out at most one line per job, and only if it has nothing to do with the posting. Within skill groups and lists, put the most relevant first.",
    "- Keywords: pick 8 to 15 key terms from the posting (skills, tools, methods, domains, worded exactly as the posting words them) that the resume genuinely backs. Each one must appear word for word in the tagline, the summary or a reworded bullet. List them in \"keywords\". In \"missing\", list up to 6 important terms from the posting that the resume does not back; never put those in the resume or the letter.",
    "",
    "What you must keep exactly:",
    "- Every other line, word for word. Only join lines that were wrapped and fix spacing.",
    "- Every section in the resume's order, every job and degree in the resume's order, with titles, dates, companies and schools exactly as written.",
    "- Never add employers, titles, dates, degrees, certifications, skills, tools or numbers the resume doesn't have.",
    "- A line that starts with a short phrase followed by a colon (\"Order to Cash (O2C): Redesigned ...\") has that phrase as its lead, without the colon.",
    "- Leave out the name and the contact line; they are added separately.",
    "",
    "Writing rules for everything you write or reword: plain, correct English; short, direct sentences; no dashes used as punctuation; no exclamation marks;",
    `none of these words: ${BANNED_WORDS.join(", ")}.`,
    "",
    "The cover letter: a short, direct note from the candidate to the hiring manager, in the candidate's voice.",
    `- 150 to 220 words in three short paragraphs. Start with "Dear ${company} team," and end with "Sincerely," and the candidate's name on the next line.`,
    "- First paragraph: open with the candidate's single strongest result for this job, with its number, said plainly. Then tie it to what this team is trying to do, as the posting describes it: its product, its customers, its mission, or the problem this role exists to solve.",
    "- Second paragraph: one or two more proofs, each a short story (the situation, what the candidate did, the result with its number), chosen for what this team needs. Talk about the work and the company, never about the posting or its requirements list.",
    "- Third paragraph: one specific, true reason this company or team appeals, taken only from facts in the posting, and what the candidate would take on first. End with one plain sentence about talking further.",
    "- Sound like a capable person writing an email: contractions are fine, mix short and longer sentences, no lists, don't summarize the resume, don't restate the job title as the opening.",
    `- Never use these phrases: ${LETTER_CLICHES.join(", ")}. Don't open with the candidate's current employer.`,
    "- Only claim what the resume supports, using its numbers exactly, and don't point out tools or skills the candidate lacks.",
    "",
    "Reply with one JSON object and nothing else:",
    '{"keywords": string[], "missing": string[], "tagline": string,',
    ' "sections": [{"title": string, "paragraphs": string[], "entries": [Entry], "roles": [{"title": string, "dates": string, "subtitle": string, "entries": [Entry]}]}],',
    ' "coverLetter": string (paragraphs separated by blank lines), "changes": string[] (2-4 short notes on what you changed and why)}',
    'Entry is {"lead": string, "text": string, "date": string, "bullet": boolean, "from": string}: "date" is a year or date printed at the end of the line (certifications), "bullet" is whether the resume shows it as a bullet, "from" is the original line when you reworded it and "" otherwise.',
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
    "Candidate resume:",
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
  const from = str(v.from, 1500);
  return text || lead ? { lead, text, date: str(v.date, 40), bullet: v.bullet === true, ...(from && { from }) } : null;
}

/** Parses the model's reply, or returns null if it isn't usable. Wording is checked separately by checkWording. */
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
    header: { name: "", tagline: str(raw.tagline, 200), contact: "" },
    sections,
    coverLetter: typeof raw.coverLetter === "string" ? plainLetter(raw.coverLetter.slice(0, 4000)) : "",
    changes: Array.isArray(raw.changes) ? raw.changes.map((c) => str(c, 300)).filter(Boolean).slice(0, 6) : [],
    keywords: terms(raw.keywords, 20).map((term) => ({ term, covered: false })),
    missing: terms(raw.missing, 8),
  };
}

/** A list of terms, given as strings or as objects like {"term": ...}. */
function terms(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const text = (v: unknown) => {
    if (!v || typeof v !== "object") return str(v, 60);
    const o = v as Record<string, unknown>;
    return str(o.term ?? o.keyword ?? o.text ?? o.name, 60);
  };
  return [...new Set(value.map(text).filter(Boolean))].slice(0, max);
}

/** Marks which posting keywords the tailored resume (not the letter) actually uses. */
export function keywordCoverage(doc: TailoredDocument): PostingKeyword[] {
  const text = normalize(documentText({ ...doc, coverLetter: "" }));
  return (doc.keywords ?? []).map(({ term }) => ({ term, covered: containsTerm(text, term) }));
}

/** What makes a cover letter read as a form letter; empty when it's fine. */
export function letterProblems(letter: string, company: string): string[] {
  const lower = letter.toLowerCase().replace(/[’]/g, "'");
  const problems = LETTER_CLICHES.filter((p) => lower.includes(p)).map((p) => `uses the stock phrase "${p}"`);
  problems.push(...BANNED_WORDS.filter((w) => ` ${lower.replace(/[^a-z0-9' -]/g, " ")} `.includes(` ${w} `)).map((w) => `uses the word "${w}"`));
  if (company && !lower.includes(company.toLowerCase())) problems.push(`never names ${company}`);
  const words = letter.split(/\s+/).filter(Boolean).length;
  if (words > 260) problems.push(`is ${words} words; keep it under 220`);
  return problems;
}

/** Asks for the same letter with its problems fixed, using only what it already says. */
export function buildLetterFixMessages(letter: string, problems: string[], company: string): ChatMessage[] {
  return [
    {
      role: "system",
      content: [
        "You revise a candidate's cover letter. Fix every listed problem and change nothing else that works.",
        "Use only facts and numbers already in the letter. Keep it 150 to 220 words in three short paragraphs, in the candidate's voice,",
        `opening with "Dear ${company || "Hiring"} team," and ending with "Sincerely," and the name. No dashes as punctuation, no exclamation marks,`,
        `none of these phrases: ${LETTER_CLICHES.join(", ")}.`,
        'Reply with one JSON object and nothing else: {"coverLetter": string (paragraphs separated by blank lines)}',
      ].join("\n"),
    },
    { role: "user", content: `Problems:\n${problems.map((p) => `- ${p}`).join("\n")}\n\nLetter:\n${letter}` },
  ];
}

export function parseLetterFix(reply: string): string {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start === -1 || end <= start) return "";
  try {
    const raw = JSON.parse(reply.slice(start, end + 1));
    return typeof raw.coverLetter === "string" ? plainLetter(raw.coverLetter.slice(0, 4000)) : "";
  } catch {
    return "";
  }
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

const numbersIn = (text: string) => new Set(text.match(/\d[\d,.]*/g)?.map(cleanNumber).filter(Boolean) ?? []);
const usesBannedWord = (text: string) => {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9' -]/g, " ")} `;
  return BANNED_WORDS.some((w) => t.includes(` ${w} `));
};

/** A rewording keeps the original's numbers and adds none, stays about as long, and avoids machine-sounding words. */
export function acceptableRewording(before: string, after: string): boolean {
  if (!after.trim() || usesBannedWord(after) || /[—–]| - /.test(after)) return false;
  if (after.length > before.length * 1.3 + 20) return false;
  const original = numbersIn(before);
  return [...numbersIn(after)].every((n) => original.has(n));
}

/**
 * Keeps the resume in the candidate's words except for the allowed targeted changes. Lines copied
 * from the resume pass; a reworded bullet passes if its original ("from") is in the resume and the
 * rewording is acceptable, otherwise it goes back to the original; anything else invented is removed.
 * Returns null when most of the resume is missing; `tally`, when given, is filled with the counts behind that.
 */
export function checkWording(doc: TailoredDocument, resumeText: string, tally?: { kept: number; removed: number }): { doc: TailoredDocument; removed: number } | null {
  const source = squash(resumeText);
  const found = (text: string) => !text || source.includes(squash(text));
  const resumeNumbers = numbersIn(resumeText);
  const edits: TailorEdit[] = [];
  let kept = 0;
  let removed = 0;

  const fix = (e: ResumeEntry, where: string): ResumeEntry | null => {
    const line = [e.lead, e.text].filter(Boolean).join(": ");
    if (found(e.lead) && found(e.text) && found(e.date)) {
      kept++;
      return { lead: e.lead, text: e.text, date: e.date, bullet: e.bullet };
    }
    if (e.from && found(e.from) && e.bullet) {
      kept++;
      if (edits.length < MAX_REWORDED && acceptableRewording(e.from, line)) {
        edits.push({ where, before: e.from, after: line });
        return { ...e, from: e.from };
      }
      const lead = e.lead && e.from.startsWith(e.lead) ? e.lead : "";
      return { lead, text: lead ? e.from.slice(lead.length).replace(/^\s*:\s*/, "") : e.from, date: e.date, bullet: e.bullet };
    }
    removed++;
    return null;
  };

  const sections = doc.sections
    .map((s) => ({
      title: s.title,
      paragraphs: s.paragraphs.filter((p) => {
        if (found(p)) return (kept++, true);
        const ok = p.length <= 1200 && !usesBannedWord(p) && !/[—–]/.test(p) && [...numbersIn(p)].every((n) => resumeNumbers.has(n));
        if (ok) edits.push({ where: s.title || "Summary", before: sectionText(resumeText, s.title), after: p });
        else removed++;
        return ok;
      }),
      entries: s.entries.map((e) => fix(e, s.title)).filter((e): e is ResumeEntry => e !== null),
      roles: s.roles
        .filter((r) => (found(r.title) && found(r.dates) && found(r.subtitle) ? (kept++, true) : (removed++, false)))
        .map((r) => ({ ...r, entries: r.entries.map((e) => fix(e, r.subtitle ? `${r.title}, ${r.subtitle}` : r.title)).filter((e): e is ResumeEntry => e !== null) })),
    }))
    .filter((s) => s.paragraphs.length || s.entries.length || s.roles.length);
  if (tally) Object.assign(tally, { kept, removed });
  if (kept === 0 || removed > kept / 4) return null;
  return { doc: { ...doc, sections, edits }, removed };
}

/** The prose under a section heading of the resume text, up to the next all-caps heading. */
function sectionText(resumeText: string, title: string): string {
  const lines = resumeText.split("\n").map((l) => l.trim());
  const start = lines.findIndex((l) => title && l.toLowerCase() === title.trim().toLowerCase());
  if (start < 0) return "";
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^[^a-z]{4,}$/.test(line) && /[A-Z]/.test(line)) break;
    if (line) body.push(line);
  }
  return body.join(" ").slice(0, 1500);
}

/**
 * The header for the tailored resume: name and contact line exactly as written, and the job-specific
 * tagline when it is short, plain and claims no number the resume doesn't have.
 */
export function tailoredHeader(original: TailoredDocument["header"], tagline: string, resumeText: string): { header: TailoredDocument["header"]; edit: TailorEdit | null } {
  const resumeNumbers = numbersIn(resumeText);
  const ok =
    tagline &&
    squash(tagline) !== squash(original.tagline) &&
    tagline.length <= Math.max(140, original.tagline.length * 1.3) &&
    !usesBannedWord(tagline) &&
    [...numbersIn(tagline)].every((n) => resumeNumbers.has(n));
  if (!ok || !original.tagline) return { header: original, edit: null };
  return { header: { ...original, tagline }, edit: { where: "Tagline", before: original.tagline, after: tagline } };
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
