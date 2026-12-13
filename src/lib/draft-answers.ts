import { extractJsonObject, type ChatMessage } from "./openrouter";

export interface DraftInput {
  fullName: string;
  about: string;
  resumeText: string;
  job: { title: string; company: string; description: string };
  questions: string[];
}

const MAX_JOB_CHARS = 12_000;
const MAX_RESUME_CHARS = 15_000;
const MAX_ANSWER_CHARS = 3000;

/** One call that writes answers to a form's open-ended questions, or declines the ones only the candidate can answer. */
export function buildDraftMessages(input: DraftInput): ChatMessage[] {
  const system = [
    "You write answers to open-ended questions on job application forms, in the candidate's voice (first person).",
    "Answer only questions that ask for motivation, interest, fit or opinion, such as \"Why do you want to work here?\",",
    "\"What attracts you to this role?\", \"Why are you a good fit?\" or \"Tell us about yourself\".",
    "Hard rules:",
    "- Ground the answer in what the job posting says about the company (its mission, product, customers, values) and in the candidate's real experience.",
    "- Use only facts in the resume and the candidate's own notes. Never invent employers, projects, numbers, tools, people or personal stories.",
    "- Weave in one or two of the candidate's traits or motivations from their notes when they fit naturally.",
    "- Be specific to this company and role; no generic praise, buzzwords or flattery. Plain, warm, confident.",
    "- 80 to 180 words unless the question asks for a different length.",
    "- Set the answer to null for anything else: facts only the candidate knows (dates, salary, notice period, numbers,",
    "  addresses, references, legal or yes/no questions, links), questions about specific events you can't find in the resume, or anything you'd have to guess.",
    'Reply with one JSON object and nothing else: {"answers": [{"n": number, "answer": string | null}]}, one entry per question.',
  ].join("\n");
  const user = [
    `Candidate: ${input.fullName || "(name not given)"}`,
    "",
    `Job: ${input.job.title} at ${input.job.company}`,
    "Job posting:",
    input.job.description.slice(0, MAX_JOB_CHARS),
    "",
    "Candidate resume:",
    input.resumeText.slice(0, MAX_RESUME_CHARS),
    "",
    "Candidate's notes about themselves:",
    input.about.trim() || "(none)",
    "",
    "Questions:",
    ...input.questions.map((q, i) => `${i + 1}. ${q}`),
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/** The written answer for each question, in order; null where the model declined or the reply was unusable. */
export function parseDrafts(reply: string, count: number): (string | null)[] {
  const out: (string | null)[] = Array(count).fill(null);
  const list = extractJsonObject(reply)?.answers;
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const { n, answer } = item as { n?: unknown; answer?: unknown };
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > count) continue;
    if (typeof answer !== "string") continue;
    const text = answer.trim();
    if (text.length >= 20) out[n - 1] = text.slice(0, MAX_ANSWER_CHARS);
  }
  return out;
}
