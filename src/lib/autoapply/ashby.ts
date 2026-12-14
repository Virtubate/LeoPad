import type { Locator, Page } from "playwright-core";
import type { ApplicationProfile } from "../application-profile";
import { resolveAnswer, type FormQuestion } from "../answers";
import { pause, waitForOutcome, watchSolver } from "./captcha";
import type { FillContext, FillResult, FilledAnswer } from "./greenhouse";

export function ashbyIds(jobKey: string): { board: string; id: string } | null {
  const [source, board, id] = jobKey.split(":");
  return source === "ashby" && board && id ? { board, id } : null;
}

export interface AshbyField {
  path: string;
  title: string;
  type: string;
  required: boolean;
  options: string[];
}

const POSTING_QUERY = `query ApiJobPosting($organizationHostedJobsPageName: String!, $jobPostingId: String!) {
  jobPosting(organizationHostedJobsPageName: $organizationHostedJobsPageName, jobPostingId: $jobPostingId) {
    id
    applicationForm { sections { fieldEntries { ... on FormFieldEntry { field isRequired isHidden } } } }
    surveyForms { sections { fieldEntries { ... on FormFieldEntry { field isRequired isHidden } } } }
  }
}`;

/** The posting's questions from the same API the Ashby job page uses, or null when the job is gone. */
export async function ashbyFields(jobKey: string): Promise<AshbyField[] | { error: string }> {
  const ids = ashbyIds(jobKey);
  if (!ids) return { error: "Not an Ashby job." };
  const resp = await fetch("https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobPosting", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      operationName: "ApiJobPosting",
      variables: { organizationHostedJobsPageName: ids.board, jobPostingId: ids.id },
      query: POSTING_QUERY,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!resp.ok) return { error: `Ashby returned HTTP ${resp.status}.` };
  type Entry = { field?: { path?: string; title?: string; type?: string; selectableValues?: { label?: string }[] }; isRequired?: boolean; isHidden?: boolean };
  type Form = { sections?: { fieldEntries?: Entry[] }[] } | null;
  const data = (await resp.json()) as { data?: { jobPosting?: { applicationForm?: Form; surveyForms?: Form[] } | null } };
  const posting = data.data?.jobPosting;
  if (!posting) return { error: "The job is no longer open." };
  const fields: AshbyField[] = [];
  for (const form of [posting.applicationForm, ...(posting.surveyForms ?? [])]) {
    for (const section of form?.sections ?? []) {
      for (const entry of section.fieldEntries ?? []) {
        const f = entry.field;
        if (!f?.path || !f.type || entry.isHidden) continue;
        fields.push({
          path: f.path,
          title: (f.title ?? "").replace(/\s+/g, " ").trim(),
          type: f.type,
          required: Boolean(entry.isRequired),
          options: f.type === "Boolean" ? ["Yes", "No"] : (f.selectableValues ?? []).map((v) => (v.label ?? "").trim()).filter(Boolean),
        });
      }
    }
  }
  return fields;
}

const TEXT_TYPES = new Set(["String", "Email", "Phone", "LongText", "Number", "SocialLink", "Url"]);
/** Link fields reject an address without its scheme ("www.linkedin.com/in/..."). */
const withScheme = (value: string) => (/^https?:\/\//i.test(value) ? value : `https://${value.replace(/^\/+/, "")}`);
const isCoverLetter = (f: AshbyField) => /cover letter/i.test(f.title);

function locationAnswer(profile: ApplicationProfile): string | null {
  return profile.contact.city ? [profile.contact.city, profile.contact.state].filter(Boolean).join(", ") : null;
}

/** The answer LeoPad would give a field, or null; files are handled by the form filler. */
function answerFor(field: AshbyField, profile: ApplicationProfile, savedAnswers: Map<string, string>, company: string): string | null {
  if (field.type === "Location") return locationAnswer(profile);
  return resolveAnswer({ label: field.title, options: field.options }, profile, savedAnswers, company);
}

/** Checks the job's questions before any browser is opened. */
export async function precheckAshby(
  jobKey: string,
  profile: ApplicationProfile,
  savedAnswers: Map<string, string>,
  company = "",
): Promise<{ unanswered: FormQuestion[] } | { error: string }> {
  const fields = await ashbyFields(jobKey);
  if ("error" in fields) return fields;
  const unanswered: FormQuestion[] = [];
  for (const field of fields) {
    if (!field.required) continue;
    if (field.type === "File") {
      if (field.path !== "_systemfield_resume" && !isCoverLetter(field)) unanswered.push({ label: field.title, options: [] });
      continue;
    }
    if (answerFor(field, profile, savedAnswers, company) === null) unanswered.push({ label: field.title, options: field.options });
  }
  return { unanswered };
}

const CONFIRMED = /thank(s| you) for applying|application (was |has been )?(successfully )?submitted|we('ve| have) received your application/i;
const REJECTED = /flagged as (possible )?spam|couldn.?t submit|could not (be )?submit/i;

async function pickOption(page: Page, input: Locator, typed: string, prefer: (option: string) => boolean): Promise<string | null> {
  await input.click();
  await input.fill(typed);
  const options = page.locator('[role="option"]:visible');
  await options.first().waitFor({ timeout: 8000 }).catch(() => undefined);
  const texts = (await options.allTextContents()).map((t) => t.replace(/\s+/g, " ").trim());
  const index = texts.findIndex(prefer);
  if (index < 0) {
    await page.keyboard.press("Escape");
    return null;
  }
  await options.nth(index).click();
  return texts[index];
}

/** Fills an Ashby application form from the profile; submits it when ctx.submit is set. */
export async function applyAshby(page: Page, jobKey: string, ctx: FillContext): Promise<FillResult> {
  const ids = ashbyIds(jobKey)!;
  const answers: FilledAnswer[] = [];
  const unanswered: FormQuestion[] = [];
  const shot = async () => {
    const form = page.locator(".ashby-application-form-container, form").first();
    const target = (await form.isVisible().catch(() => false)) ? form : page;
    return Buffer.from(await target.screenshot({ type: "jpeg", quality: 70 }));
  };
  let formScreenshot: Buffer | null = null;
  const done = async (status: FillResult["status"], reason: string): Promise<FillResult> => ({
    status, reason, answers, unanswered, screenshot: await shot().catch(() => null), formScreenshot,
  });

  const fields = await ashbyFields(jobKey);
  if ("error" in fields) return done("failed", fields.error);
  const solver = watchSolver(page);
  await page.goto(`https://jobs.ashbyhq.com/${encodeURIComponent(ids.board)}/${encodeURIComponent(ids.id)}/application`, {
    waitUntil: "domcontentloaded",
    timeout: 45_000,
  });
  await page.locator('[id="_systemfield_name"]').waitFor({ timeout: 30_000 });

  for (const field of fields) {
    await pause(page);
    const label = field.title;
    const entry = page.locator(`[data-field-path="${field.path}"], fieldset:has(label[for="${field.path}"])`).first();
    if (!(await entry.count())) {
      if (field.required) unanswered.push({ label, options: field.options });
      continue;
    }
    if (field.type === "File") {
      const file = field.path === "_systemfield_resume" ? ctx.resume : isCoverLetter(field) ? ctx.coverLetter : null;
      if (file) {
        await entry.locator('input[type="file"]').setInputFiles({ name: file.name, mimeType: "application/pdf", buffer: file.buffer });
        answers.push({ label: file === ctx.resume ? "Resume" : "Cover letter", value: file.name });
      } else if (isCoverLetter(field) && field.required) {
        return done("failed", "This form requires a cover letter. Turn on resume tailoring so LeoPad writes one.");
      } else if (field.required) {
        unanswered.push({ label, options: [] });
      }
      continue;
    }

    const value = answerFor(field, ctx.profile, ctx.savedAnswers, ctx.company);
    if (!value) {
      if (field.required) unanswered.push({ label, options: field.options });
      continue;
    }
    let filled: string | null = value;
    if (field.type === "Location") {
      const city = ctx.profile.contact.city.toLowerCase();
      const state = ctx.profile.contact.state.toLowerCase();
      filled = await pickOption(page, entry.locator('input[role="combobox"]'), ctx.profile.contact.city, (o) => {
        const lower = o.toLowerCase();
        return lower.startsWith(`${city},`) && (!state || state.length <= 3 || lower.includes(state));
      });
    } else if (field.type === "Boolean") {
      await entry.locator(`button[data-option="${value.toLowerCase().startsWith("y") ? "yes" : "no"}"]`).click();
    } else if (field.type === "ValueSelect" || field.type === "MultiValueSelect") {
      const choice = entry.getByLabel(value, { exact: true });
      if (await choice.count()) await choice.first().check();
      else filled = await pickOption(page, entry.locator('input[role="combobox"]').first(), value, (o) => o === value);
    } else if (TEXT_TYPES.has(field.type) || field.type === "Date") {
      filled = field.type === "Url" || field.type === "SocialLink" ? withScheme(value) : value;
      await entry.locator("input, textarea").first().fill(filled);
    } else {
      filled = null;
    }
    if (filled) answers.push({ label, value: filled });
    else if (field.required) unanswered.push({ label, options: field.options });
  }

  if (unanswered.length) return done("needs_answers", `${unanswered.length} questions your answers don't cover.`);
  if (!ctx.submit) return done("dry_run", "Filled the form without submitting.");

  formScreenshot = await shot().catch(() => null);
  await pause(page, 1000, 2000);
  await page.getByRole("button", { name: /submit application/i }).click();
  const outcome = await waitForOutcome(page, solver, {
    confirmed: (timeout) => page.getByText(CONFIRMED).first().waitFor({ timeout }),
    success: (timeout) => page.locator(".ashby-application-form-success-container").waitFor({ timeout }),
    rejected: (timeout) => page.getByText(REJECTED).first().waitFor({ timeout }),
  }, 45_000);
  if (outcome === "confirmed" || outcome === "success") return done("submitted", "Ashby confirmed the application.");
  if (outcome === "captcha") return { ...(await done("failed", "Ashby showed a picture captcha the automated browser couldn't pass. Apply to this one yourself.")), captcha: true };
  if (outcome === "rejected") return done("failed", "Ashby didn't accept the submission from the automated browser. Apply to this one yourself.");
  const invalid = await page.locator('[aria-invalid="true"], [class*="_error_"]').count();
  return done("failed", invalid ? `The form rejected ${invalid} fields after submitting.` : "Ashby didn't confirm the application.");
}
