import { containsTerm, normalize } from "./text";

export interface TailoredRole {
  title: string;
  company: string;
  location: string;
  dates: string;
  bullets: string[];
}

export interface TailoredDocument {
  headline: string;
  contact: string;
  summary: string;
  skills: string[];
  experience: TailoredRole[];
  education: string[];
  certifications: string[];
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

export function buildMessages(input: TailorInput): { role: "system" | "user"; content: string }[] {
  const system = [
    "You tailor resumes and write cover letters for job applications.",
    "Hard rules:",
    "- Use only facts stated in the candidate's resume. Never add employers, titles, dates, degrees, certifications, tools, skills or numbers that the resume does not contain.",
    "- You may reorder, shorten, merge and reword bullets, and choose which ones to keep, to emphasize what the job and the focus role ask for.",
    "- Keep every metric exactly as written in the resume.",
    "- Write in plain, specific language. No buzzword filler.",
    "- The cover letter is under 250 words, addressed to the hiring team, and only claims what the resume supports.",
    "Reply with one JSON object and nothing else, with these keys:",
    '{"headline": string, "contact": string (city, phone, email and links exactly as in the resume, separated by " | "), "summary": string (2-3 sentences), "skills": string[] (most relevant first, max 18),',
    '"experience": [{"title": string, "company": string, "location": string, "dates": string, "bullets": string[] (3-6)}],',
    '"education": string[], "certifications": string[], "coverLetter": string (paragraphs separated by blank lines),',
    '"changes": string[] (3-6 short notes on what you emphasized and why)}',
  ].join("\n");
  const user = [
    `Focus role: ${input.focusRole}`,
    `Candidate name: ${input.fullName || "(not given)"}`,
    "",
    `Job: ${input.job.title} at ${input.job.company}`,
    "Job description:",
    input.job.description.slice(0, MAX_JOB_CHARS),
    "",
    "Candidate resume (the only source of facts):",
    input.resumeText.slice(0, MAX_RESUME_CHARS),
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

function str(value: unknown, max = 2000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function strList(value: unknown, maxItems: number, maxLength = 400): string[] {
  return Array.isArray(value) ? value.map((v) => str(v, maxLength)).filter(Boolean).slice(0, maxItems) : [];
}

/** Parses the model's reply into a document, or returns null if it isn't usable. */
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
  const experience = Array.isArray(raw.experience)
    ? raw.experience.slice(0, 10).map((r: Record<string, unknown>) => ({
        title: str(r?.title, 200),
        company: str(r?.company, 200),
        location: str(r?.location, 200),
        dates: str(r?.dates, 100),
        bullets: strList(r?.bullets, 8),
      }))
    : [];
  const doc: TailoredDocument = {
    headline: str(raw.headline, 200),
    contact: str(raw.contact, 300),
    summary: str(raw.summary, 1500),
    skills: strList(raw.skills, 24, 80),
    experience: experience.filter((r) => r.title || r.company),
    education: strList(raw.education, 6),
    certifications: strList(raw.certifications, 10),
    coverLetter: str(raw.coverLetter, 4000),
    changes: strList(raw.changes, 8),
  };
  return doc.summary && doc.experience.length ? doc : null;
}

/**
 * Numbers in the tailored text that never appear in the resume. Each one is a claim the
 * candidate can't back up, so the page shows them for review.
 */
export function unverifiedNumbers(doc: TailoredDocument, resumeText: string): string[] {
  const source = new Set(resumeText.match(/\d[\d,.]*/g)?.map(cleanNumber) ?? []);
  const text = [
    doc.headline, doc.summary, doc.coverLetter,
    ...doc.experience.flatMap((r) => [r.title, r.company, r.dates, ...r.bullets]),
    ...doc.education, ...doc.certifications,
  ].join(" ");
  const found = text.match(/\d[\d,.]*/g)?.map(cleanNumber) ?? [];
  return [...new Set(found.filter((n) => n && !source.has(n)))];
}

function cleanNumber(n: string): string {
  return n.replace(/[.,]+$/, "").replace(/,/g, "");
}

/**
 * Without an AI key (local development), builds a plain version by ordering the resume's
 * own lines by how many of the job's terms they mention. Nothing is reworded.
 */
export function sampleTailoring(input: TailorInput, skills: string[]): TailoredDocument {
  const jobText = normalize(`${input.job.title} ${input.job.description}`);
  const relevant = skills.filter((s) => containsTerm(jobText, s));
  const lines = input.resumeText
    .split(/\n|(?<=[.!?])\s+(?=[A-Z])/)
    .map((l) => l.replace(/^[•●\-\s]+/, "").trim())
    .filter((l) => l.length > 40 && l.length < 400);
  const scored = lines
    .map((line) => ({ line, hits: relevant.filter((s) => containsTerm(normalize(line), s)).length }))
    .filter((l) => l.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 6);
  return {
    headline: input.focusRole,
    contact: "",
    summary: `Sample tailoring without an AI model: these are your own resume lines that mention the most terms from the ${input.job.title} posting.`,
    skills: [...relevant, ...skills.filter((s) => !relevant.includes(s))].slice(0, 18),
    experience: [{ title: "Most relevant lines from your resume", company: "", location: "", dates: "", bullets: scored.map((s) => s.line) }],
    education: [],
    certifications: [],
    coverLetter: "",
    changes: [`Matched ${relevant.length} of your skills to the posting.`, "Add an OpenRouter key to get a fully rewritten resume and cover letter."],
  };
}

export const DEFAULT_MODEL = "x-ai/grok-4.7";

export async function callOpenRouter(
  apiKey: string,
  model: string,
  messages: ReturnType<typeof buildMessages>,
): Promise<string> {
  const resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "X-Title": "LeoPad" },
    body: JSON.stringify({ model, messages, temperature: 0.3, max_tokens: 4000, response_format: { type: "json_object" } }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!resp.ok) throw new Error(`OpenRouter returned HTTP ${resp.status}`);
  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error("OpenRouter returned no content");
  return content;
}
