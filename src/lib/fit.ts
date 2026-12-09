import { extractJsonObject, type ChatMessage } from "./openrouter";
import { normalize } from "./text";

export type Verdict = "strong" | "good" | "stretch" | "weak";
export type Met = "yes" | "partial" | "no";

export interface Requirement {
  text: string;
  importance: "must" | "nice";
  met: Met;
  evidence: string;
}

export interface FitReview {
  score: number;
  verdict: Verdict;
  summary: string;
  requirements: Requirement[];
  gaps: string[];
}

export interface FitInput {
  resumeText: string;
  yearsExperience: number;
  job: { title: string; company: string; description: string };
}

const MAX_JOB_CHARS = 10_000;
const MAX_RESUME_CHARS = 16_000;

export function buildFitMessages(input: FitInput): ChatMessage[] {
  const system = [
    "You are an experienced recruiter screening one candidate for one job.",
    "Read what the job expects: its required and preferred qualifications and the day-to-day work it describes.",
    "Compare each expectation with what the candidate has actually done, according to the resume: the kind of work, the domain and industry, the systems and tools used hands-on, the scope and seniority, and the years.",
    "Rules:",
    "- Credit an expectation only when the resume shows the candidate doing that work. A keyword in a skills list without matching experience is at most partial.",
    "- Similar work in a different domain or with a different tool is partial, and say what is similar.",
    "- Required qualifications weigh far more than preferred ones. Missing several required ones means a weak fit even if the title matches.",
    "- Ignore visa, location and salary; those are checked elsewhere.",
    "- Evidence quotes or closely paraphrases the resume. Never invent experience.",
    "Score from 0 to 100: 85+ strong (meets nearly every requirement), 70-84 good (meets the core, small gaps), 50-69 stretch (meaningful gaps), below 50 weak.",
    "Reply with one JSON object and nothing else:",
    '{"score": number, "verdict": "strong"|"good"|"stretch"|"weak", "summary": string (2 sentences, plain language, addressed to the candidate as "you"),',
    '"requirements": [{"text": string (short), "importance": "must"|"nice", "met": "yes"|"partial"|"no", "evidence": string (from the resume, or what is missing)}] (the 5-10 that matter most),',
    '"gaps": string[] (0-4 short notes on what you would need to show or learn)}',
  ].join("\n");
  const user = [
    `Job: ${input.job.title} at ${input.job.company}`,
    "Job description:",
    input.job.description.slice(0, MAX_JOB_CHARS),
    "",
    `The candidate says they have ${input.yearsExperience} years of experience.`,
    "Candidate resume:",
    input.resumeText.slice(0, MAX_RESUME_CHARS),
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

function str(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function verdictFor(score: number): Verdict {
  return score >= 85 ? "strong" : score >= 70 ? "good" : score >= 50 ? "stretch" : "weak";
}

/** Validates the model's reply; null when it isn't usable. */
export function parseFitReview(reply: string): FitReview | null {
  const raw = extractJsonObject(reply);
  if (!raw || typeof raw.score !== "number" || !Number.isFinite(raw.score)) return null;
  const score = Math.round(Math.min(Math.max(raw.score, 0), 100));
  const requirements = (Array.isArray(raw.requirements) ? raw.requirements : [])
    .slice(0, 12)
    .map((r: Record<string, unknown>): Requirement => ({
      text: str(r?.text, 200),
      importance: r?.importance === "nice" ? "nice" : "must",
      met: r?.met === "yes" || r?.met === "partial" ? r.met : "no",
      evidence: str(r?.evidence, 300),
    }))
    .filter((r) => r.text);
  const summary = str(raw.summary, 600);
  if (!summary || requirements.length === 0) return null;
  return {
    score,
    // The score is the model's number; the verdict always follows it so the two never disagree.
    verdict: verdictFor(score),
    summary,
    requirements,
    gaps: (Array.isArray(raw.gaps) ? raw.gaps : []).map((g) => str(g, 200)).filter(Boolean).slice(0, 4),
  };
}

const REQUIREMENT_HEADINGS =
  /(requirements|qualifications|what you(?:'|’)?ll bring|what you bring|you have|about you|who you are|what we(?:'|’)?re looking for|you(?:'|’)?ll need|must have)/i;
const STOP = new Set(
  "with have that this from your will their they them into more than years year experience ability strong work working including such using across within other plus about what like able skills knowledge understanding".split(" "),
);

function words(text: string): string[] {
  return normalize(text)
    .split(" ")
    .filter((w) => w.length > 3 && !STOP.has(w));
}

/** The job's requirement sentences, found after a heading such as "Qualifications". */
export function requirementSentences(description: string, max = 8): string[] {
  const match = REQUIREMENT_HEADINGS.exec(description);
  const window = match ? description.slice(match.index + match[0].length, match.index + 2500) : description.slice(0, 2500);
  return window
    .split(/(?<=[.!?;])\s+|\s+[•·▪-]\s+/)
    .map((s) => s.trim().replace(/^[:\s]+/, ""))
    .filter((s) => s.length >= 25 && s.length <= 300 && words(s).length >= 3)
    .slice(0, max);
}

/** Word-overlap stand-in used when no AI model is configured. Clearly labeled as a sample in the UI. */
export function sampleFitReview(input: FitInput): FitReview {
  const resume = new Set(words(input.resumeText));
  const requirements = requirementSentences(input.job.description).map((text): Requirement => {
    const w = [...new Set(words(text))];
    const found = w.filter((x) => resume.has(x));
    const ratio = w.length ? found.length / w.length : 0;
    return {
      text,
      importance: "must",
      met: ratio >= 0.5 ? "yes" : ratio >= 0.25 ? "partial" : "no",
      evidence: found.length ? `Your resume mentions: ${found.slice(0, 6).join(", ")}` : "Not found in your resume",
    };
  });
  const points = requirements.reduce((sum, r) => sum + (r.met === "yes" ? 1 : r.met === "partial" ? 0.5 : 0), 0);
  const score = requirements.length ? Math.round((points / requirements.length) * 100) : 0;
  return {
    score,
    verdict: verdictFor(score),
    summary: `Sample review without an AI model: ${requirements.filter((r) => r.met !== "no").length} of ${requirements.length} requirement sentences share words with your resume.`,
    requirements,
    gaps: [],
  };
}
