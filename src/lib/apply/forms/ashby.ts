import type { Locator, Page } from "playwright-core";
import type { ApplicationProfile } from "@/lib/profile/application-profile";
import type { FormQuestion } from "@/lib/answers/rules";
import { isCoverLetterPlace } from "@/lib/apply/checklist";
import { pause, recaptchaRescue, RESCUED, waitForOutcome, watchSolver } from "./captcha";
import { EMPLOYER_LIMIT, fillReport, unsupported, type FillContext, type FillResult, type FormAdapter } from "./types";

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

/** The posting's questions from the same API the Ashby job page uses, or an error when the job is gone. */
async function ashbyFields(jobKey: string): Promise<AshbyField[] | { error: string }> {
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
/** A place for the cover letter: a file field named for one, or a long text box that is the letter itself. */
const isCoverLetter = (f: AshbyField) =>
  isCoverLetterPlace({ kind: f.type === "File" ? "file" : f.type === "LongText" ? "longText" : "other", label: f.title });

function locationAnswer(profile: ApplicationProfile): string | null {
  return profile.contact.city ? [profile.contact.city, profile.contact.state].filter(Boolean).join(", ") : null;
}

/** The job's required questions, read before any browser is opened. The location comes from the profile. */
async function ashbyQuestions(jobKey: string): Promise<{ questions: FormQuestion[] } | { error: string }> {
  const fields = await ashbyFields(jobKey);
  if ("error" in fields) return fields;
  const questions: FormQuestion[] = [];
  for (const field of fields) {
    if (!field.required || field.type === "Location") continue;
    if (field.type === "File") {
      if (field.path !== "_systemfield_resume" && !isCoverLetter(field)) return unsupported(field.title);
      continue;
    }
    // A text box for the cover letter gets the letter, so it isn't a question for the answer engine.
    if (isCoverLetter(field)) continue;
    questions.push({ label: field.title, options: field.options });
  }
  return { questions };
}

const CONFIRMED = /thank(s| you) for applying|application (was |has been )?(successfully )?submitted|we('ve| have) received your application/i;
const REJECTED = /flagged as (possible )?spam|couldn.?t submit|could not (be )?submit/i;
/** What Ashby says when it turned the form down over its captcha, and so took nothing. */
const CAPTCHA_REFUSED = /verifying this submission with CAPTCHA|flagged as (possible )?spam/i;
/**
 * Whether Ashby's refusal is an employer's cap on applications. Each employer writes its own:
 * "You have reached your application limit … we limit applications to …" (Ramp), "we limit the
 * number of applications … If you've reached this limit" (Decagon).
 */
export function isEmployerLimit(said: string): boolean {
  return /application limit|limit(s|ed)? (the number of )?applications|reached (this|the|your|our) limit/i.test(said);
}

/** Ashby's own words for why it didn't take the form, without the heading. Empty when the page doesn't say. */
async function refusal(page: Page): Promise<string> {
  const box = page.locator(".ashby-application-form-failure-container").first();
  // Without the container's class, the box around the heading holds the same words.
  const text = (await box.innerText({ timeout: 3000 }).catch(() => ""))
    || (await page.getByText(REJECTED).first().locator("xpath=..").innerText({ timeout: 3000 }).catch(() => ""));
  return text.replace(/we couldn.?t submit your application/i, "").replace(/\s+/g, " ").trim().slice(0, 300);
}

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

/** Fills an Ashby application form; submits it when ctx.submit is set. */
async function fillAshby(page: Page, jobKey: string, ctx: FillContext): Promise<FillResult> {
  const ids = ashbyIds(jobKey)!;
  const report = fillReport(page, ".ashby-application-form-container, form", ctx);
  const { answers, unanswered, stuck } = report;
  const done = report.done.bind(report);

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
    if (isCoverLetter(field)) report.slots.coverLetter = true;
    const entry = page.locator(`[data-field-path="${field.path}"], fieldset:has(label[for="${field.path}"])`).first();
    if (!(await entry.count())) {
      if (field.required) unanswered.push({ label, options: field.options });
      continue;
    }
    if (field.type === "File") {
      const file = field.path === "_systemfield_resume" ? ctx.resume : isCoverLetter(field) ? ctx.coverLetter : null;
      if (file) {
        await report.upload(file === ctx.resume ? "Resume" : "Cover letter", entry.locator('input[type="file"]'), entry, file);
      } else if (isCoverLetter(field) && field.required) {
        return done("failed", "This form requires a cover letter. Turn on resume tailoring so LeoPad writes one.");
      } else if (field.required) {
        return done("failed", unsupported(label).error);
      }
      continue;
    }
    if (isCoverLetter(field) && ctx.coverLetter) {
      await report.paste("Cover letter", entry.locator("textarea").first(), ctx.coverLetter.text);
      continue;
    }

    const value = field.type === "Location"
      ? locationAnswer(ctx.profile)
      : await ctx.answer({ label, options: field.options }, field.required);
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
    else if (field.required) stuck.push(label);
  }

  const incomplete = await report.incomplete();
  if (incomplete) return incomplete;
  const submit = page.getByRole("button", { name: /submit application/i });
  if (!ctx.submit) return report.dryRun(submit);

  await report.captureForm();
  const rescue = await recaptchaRescue(page, jobKey);
  await pause(page, 1000, 2000);
  await submit.click();
  const outcome = await waitForOutcome(page, solver, {
    confirmed: (timeout) => page.getByText(CONFIRMED).first().waitFor({ timeout }),
    success: (timeout) => page.locator(".ashby-application-form-success-container").waitFor({ timeout }),
    rejected: (timeout) => page.getByText(REJECTED).first().waitFor({ timeout }),
  }, 45_000, rescue);
  if (outcome === "confirmed" || outcome === "success") {
    return done("submitted", rescue?.used() ? `Ashby confirmed the application. ${RESCUED}` : "Ashby confirmed the application.");
  }
  if (outcome === "captcha") return done("failed", "Ashby showed a picture captcha the automated browser couldn't pass. Apply to this one yourself.", true);
  if (outcome === "rejected") {
    const said = await refusal(page);
    if (isEmployerLimit(said)) return { ...(await done("failed", `${EMPLOYER_LIMIT} Ashby showed: "${said}"`)), employerLimit: true };
    // Ashby said it turned the form down over the captcha, so nothing was sent and a fresh browser may try again.
    if (CAPTCHA_REFUSED.test(said)) {
      return done("failed", rescue?.used()
        ? "Ashby didn't accept the captcha service's answer to its picture test. LeoPad will try again."
        : "Ashby turned the form down over its captcha check without showing a picture test. LeoPad will try again.", true);
    }
    return done("failed", said ? `Ashby didn't take the application. It said: "${said}" Apply to this one yourself.` : "Ashby didn't accept the submission from the automated browser. Apply to this one yourself.");
  }
  return report.unconfirmed("Ashby", '[aria-invalid="true"], [class*="_error_"]');
}

/**
 * Each employer picks how strict Ashby's reCAPTCHA is. On the strict ones Google showed a picture
 * test to about 6 in 7 data-center browsers and 1 in 2 residential ones, decided anew for every
 * browser, and Browserbase's solver doesn't act on it. So every try uses a residential address,
 * and a blocked try is repeated with a fresh one. With a captcha service key, a picture test is
 * first handed to the service (`recaptchaRescue`); the retries remain for when that doesn't work.
 */
export const ashby: FormAdapter = { questions: ashbyQuestions, fill: fillAshby, captcha: { tries: 4, proxyFirst: true } };
