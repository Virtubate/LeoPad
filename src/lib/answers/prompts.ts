import { extractJsonObject, type ChatMessage } from "@/lib/ai/openrouter";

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
    "Answer questions that need a written paragraph: motivation, interest, fit or opinion (\"Why do you want to work here?\",",
    "\"Why are you a good fit?\", \"Tell us about yourself\"), and questions about the candidate's experience (\"Describe your",
    "experience with X\", \"Tell us about a time you...\") when the resume holds a real example to build the answer on.",
    "Hard rules:",
    "- Ground the answer in what the job posting says about the company (its mission, product, customers, values) and in the candidate's real experience.",
    "- Use only facts in the resume and the candidate's own notes. Never invent employers, projects, numbers, tools, people or personal stories.",
    "- Weave in one or two of the candidate's traits or motivations from their notes when they fit naturally.",
    "- Be specific to this company and role; no generic praise, buzzwords or flattery. Plain, warm, confident.",
    "- 80 to 180 words unless the question asks for a different length.",
    "- For an experience question, name the employer or project from the resume, what the candidate did and the result the resume gives. Complete sentences, no note form.",
    "- Set the answer to null for anything else: questions a few words answer (dates, salary, notice period, numbers, names,",
    "  addresses, references, legal or yes/no questions, links), experience the resume doesn't show, or anything you'd have to guess.",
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

export interface ChoiceQuestion {
  label: string;
  options: string[];
  /** What the candidate already said on this subject, in words that match none of the options. */
  known?: string | null;
}

export interface ChoiceInput {
  facts: string;
  savedAnswers: { question: string; answer: string }[];
  resumeText: string;
  job: { title: string; company: string };
  questions: ChoiceQuestion[];
}

/**
 * One call that answers the form questions no rule or saved answer covered: choices and short
 * factual fields, from the candidate's facts, their earlier answers and the resume.
 */
export function buildChoiceMessages(input: ChoiceInput): ChatMessage[] {
  const system = [
    "You fill in job application questions for a candidate, the way a careful assistant who knows them would.",
    "Answer from the candidate's facts, their earlier answers to similar questions, and the resume. When none of those decides it,",
    "use the standard answer a typical applicant gives:",
    "- Work authorization: \"authorized\", \"eligible\" or \"legal right\" to work is the facts' authorizedUS, also for a candidate who needs",
    "  sponsorship. Only wordings like \"without sponsorship\", \"unrestricted\" or \"permanent\" are No for a candidate who needs sponsorship.",
    "- Referred by, or know someone at, the company: No. Worked at this company before: No, unless the resume shows it.",
    "- How did you hear about us: the company's careers page (or the closest option).",
    "- Portfolio or personal website: No, unless the facts list one. LinkedIn or other profile links: the link from the facts.",
    "- Willing to take a background check or drug test, or to follow the company's policies: Yes.",
    "- Optional marketing, text-message or talent-community sign-ups: No.",
    "- Location, education, current employer, years of experience, skills and tools: from the facts and resume.",
    "When a question comes with the candidate's own answer, choose the option that means the same thing.",
    "Set the answer to null when only the candidate can know and the facts don't say (for example a GPA, salary, a specific date,",
    "or anything you'd have to guess). Never invent schools, employers, numbers or credentials.",
    "Questions about criminal history, security clearances, citizenship or export-control status are null too, unless the facts or an",
    "earlier answer state it: a wrong answer there can't be taken back.",
    "For a question with options, the answer must be one of the options, copied exactly.",
    "A question without options gets a short fact: a few words, or one plain sentence under 200 characters. Set it to null when it asks",
    "the candidate to describe, explain or tell a story, or needs more than one sentence.",
    'Reply with one JSON object and nothing else: {"answers": [{"n": number, "answer": string | null}]}, one entry per question.',
  ].join("\n");
  const user = [
    `Job: ${input.job.title} at ${input.job.company}`,
    "",
    "Candidate facts:",
    input.facts,
    "",
    "Candidate's earlier answers:",
    ...(input.savedAnswers.length ? input.savedAnswers.map((a) => `- ${a.question}: ${a.answer}`) : ["(none)"]),
    "",
    "Candidate resume:",
    input.resumeText.slice(0, MAX_RESUME_CHARS),
    "",
    "Questions:",
    ...input.questions.map((q, i) =>
      [
        `${i + 1}. ${q.label}`,
        ...(q.options.length ? [`   Options: ${q.options.map((o) => JSON.stringify(o)).join(", ")}`] : []),
        ...(q.known ? [`   Candidate's own answer: ${JSON.stringify(q.known)}`] : []),
      ].join("\n"),
    ),
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/** Each question's answer, in order; null where the model declined or picked something that isn't an option. */
export function parseChoices(reply: string, questions: ChoiceQuestion[]): (string | null)[] {
  const out: (string | null)[] = Array(questions.length).fill(null);
  const list = extractJsonObject(reply)?.answers;
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const { n, answer } = item as { n?: unknown; answer?: unknown };
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > questions.length || typeof answer !== "string") continue;
    const text = answer.trim();
    const { options } = questions[n - 1];
    if (!text) continue;
    if (options.length) out[n - 1] = options.find((o) => o.trim().toLowerCase() === text.toLowerCase()) ?? null;
    else if (text.length <= 300) out[n - 1] = text;
  }
  return out;
}
