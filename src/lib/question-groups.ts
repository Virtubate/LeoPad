export interface OpenQuestion {
  id: string;
  label: string;
  options: string[];
  jobKey: string | null;
  company: string | null;
  title: string | null;
}

/** The open questions of one application that's on hold until the user answers. */
export interface WaitingJob {
  jobKey: string | null;
  company: string;
  title: string;
  questions: OpenQuestion[];
}

/** One group per job whose form first asked the questions, oldest first, in the order given. */
export function groupByJob(questions: OpenQuestion[]): WaitingJob[] {
  const groups = new Map<string, WaitingJob>();
  for (const q of questions) {
    const id = q.jobKey ?? "";
    const group = groups.get(id) ?? { jobKey: q.jobKey, company: q.company ?? "Other forms", title: q.title ?? "", questions: [] };
    group.questions.push(q);
    groups.set(id, group);
  }
  return [...groups.values()];
}

export const fillCompany = (label: string, company: string | null) => label.replaceAll("[Company]", company ?? "the company");
