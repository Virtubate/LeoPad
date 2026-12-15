import { isCoverLetterPlace } from "@/lib/apply/checklist";
import { decodeEntities } from "@/lib/core/text";

/**
 * Whether a job's form has a place for a cover letter, read from the job board's own description of
 * the form. This is deliberately separate from the form adapters: they decide what to fill from
 * what they find on the page, and this says what the page should have had. If an adapter doesn't
 * recognise a place for the letter, the two disagree and the application isn't sent.
 * Null when the site can't say: the job closed, the request failed, or the board isn't covered here.
 */
export async function coverLetterPlaceOnSite(jobKey: string): Promise<boolean | null> {
  const [source, board, id] = jobKey.split(":");
  if (!board || !id) return null;
  try {
    if (source === "greenhouse") return await onGreenhouse(board, id);
    if (source === "ashby") return await onAshby(board, id);
  } catch {
    // Falls through: unknown.
  }
  return null;
}

/** A busy site answers 429 or 5xx now and then; one more try a moment later usually gets through. */
async function fetchTwice(url: string, init: RequestInit = {}): Promise<Response> {
  const once = () => fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  const first = await once();
  if (first.ok || (first.status !== 429 && first.status < 500)) return first;
  await new Promise((resolve) => setTimeout(resolve, 1500));
  return once();
}

const plain = (text: string | undefined) => decodeEntities(text ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

async function onGreenhouse(board: string, id: string): Promise<boolean | null> {
  const resp = await fetchTwice(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs/${encodeURIComponent(id)}?questions=true`);
  if (!resp.ok) return null;
  const data = (await resp.json()) as { questions?: { label?: string; fields?: { name?: string; type?: string }[] }[] };
  if (!Array.isArray(data.questions)) return null;
  return data.questions.some((question) =>
    (question.fields ?? []).some(
      (field) =>
        // Greenhouse's own cover letter field, as a file or as text.
        field.name === "cover_letter" || field.name === "cover_letter_text" ||
        isCoverLetterPlace({ kind: field.type === "input_file" ? "file" : field.type === "textarea" ? "longText" : "other", label: plain(question.label) }),
    ),
  );
}

async function onAshby(board: string, id: string): Promise<boolean | null> {
  const resp = await fetchTwice("https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobPosting", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      operationName: "ApiJobPosting",
      variables: { organizationHostedJobsPageName: board, jobPostingId: id },
      query: `query ApiJobPosting($organizationHostedJobsPageName: String!, $jobPostingId: String!) {
        jobPosting(organizationHostedJobsPageName: $organizationHostedJobsPageName, jobPostingId: $jobPostingId) {
          applicationForm { sections { fieldEntries { ... on FormFieldEntry { field isHidden } } } }
        }
      }`,
    }),
  });
  if (!resp.ok) return null;
  type Entry = { field?: { title?: string; type?: string }; isHidden?: boolean };
  const data = (await resp.json()) as { data?: { jobPosting?: { applicationForm?: { sections?: { fieldEntries?: Entry[] }[] } | null } | null } };
  const form = data.data?.jobPosting?.applicationForm;
  if (!form) return null;
  return (form.sections ?? []).some((section) =>
    (section.fieldEntries ?? []).some(
      (entry) =>
        !entry.isHidden && entry.field !== undefined &&
        isCoverLetterPlace({ kind: entry.field.type === "File" ? "file" : entry.field.type === "LongText" ? "longText" : "other", label: plain(entry.field.title) }),
    ),
  );
}
