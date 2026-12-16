import type { Locator, Page } from "playwright-core";
import type { FormQuestion } from "@/lib/answers/rules";
import type { ApplicationProfile } from "@/lib/profile/application-profile";
import { formProblems } from "@/lib/apply/checklist";

export interface FilledAnswer {
  label: string;
  value: string;
}

export interface FillResult {
  status: "submitted" | "dry_run" | "needs_answers" | "failed";
  reason: string;
  answers: FilledAnswer[];
  unanswered: FormQuestion[];
  screenshot: Buffer | null;
  /** The whole filled form, taken just before Submit is clicked. */
  formScreenshot?: Buffer | null;
  /** A captcha challenge stopped the submission, so the form was never sent. */
  captcha?: boolean;
  /** The employer turned the application down because this person has reached its cap on applications. `reason` starts with `EMPLOYER_LIMIT`. */
  employerLimit?: boolean;
  /** The form has a place for a cover letter: the form filler saw one, or the site's own description lists one. */
  coverLetterSlot?: boolean;
}

/** How the reason begins when an employer's cap on applications stopped one. The queue's company hold looks for it. */
export const EMPLOYER_LIMIT = "This employer limits how many of its jobs one person can apply to, and you've reached that limit.";

/** What a form adapter needs to fill one application. */
export interface FillContext {
  profile: ApplicationProfile;
  /**
   * The answer for a form question, or null when only the user can give it. Optional questions
   * (required = false) get only what the profile and saved answers cover, never AI.
   */
  answer: (question: FormQuestion, required?: boolean) => Promise<string | null>;
  /** When the current job began, for the employment section. */
  currentStart: { month: string; year: string } | null;
  resume: { name: string; buffer: Buffer };
  /** The letter as a PDF, and as text for a form that takes it in a text box. Null when none is to be sent. */
  coverLetter: { name: string; buffer: Buffer; text: string } | null;
  /**
   * The job board's own description of the form lists a place for a cover letter (`places.ts`).
   * Read apart from the page, so a place the form filler doesn't recognise still stops the application.
   */
  coverLetterPlace: boolean;
  submit: boolean;
  /** Resolves with the code from the application inbox, or null when none arrives. */
  getCode: (since: Date) => Promise<string | null>;
}

/** One applicant tracking system's application form: how to read its questions and how to fill it. */
export interface FormAdapter {
  /** The form's required questions, read without opening a browser. An error means the job can't be auto-applied to. */
  questions: (jobKey: string) => Promise<{ questions: FormQuestion[] } | { error: string }>;
  fill: (page: Page, jobKey: string, ctx: FillContext) => Promise<FillResult>;
  /**
   * What to do about the site's captcha, from measurements on its live forms: how many times the
   * form may be opened when a captcha blocks it (2 when not set), and whether even the first try
   * needs a residential address.
   */
  captcha?: { tries: number; proxyFirst: boolean };
}

/** The documents an application carries; also the labels they are recorded under. */
type Document = "Resume" | "Cover letter";
/** How long a form may take to show a file it was given. */
const UPLOAD_MS = 30_000;

/** Collects what a fill did, and builds its result with a screenshot of the form. */
export function fillReport(page: Page, formSelector: string, ctx: Pick<FillContext, "coverLetter" | "coverLetterPlace">) {
  const answers: FilledAnswer[] = [];
  const unanswered: FormQuestion[] = [];
  const stuck: string[] = [];
  const slots = { coverLetter: false };
  /** The documents put on the form, each with a way to see whether the form still shows it. */
  const placed: { label: Document; shown: () => Promise<boolean> }[] = [];
  const has = (label: Document) => placed.some((p) => p.label === label);
  let formScreenshot: Buffer | null = null;
  const shot = async () => {
    const form = page.locator(formSelector).first();
    const target = (await form.isVisible().catch(() => false)) ? form : page;
    return Buffer.from(await target.screenshot({ type: "jpeg", quality: 70 }));
  };
  return {
    answers,
    /** Required questions nobody but the user can answer. */
    unanswered,
    /** Required fields whose answer is known but the form wouldn't take it. */
    stuck,
    /** Set `coverLetter` when the form has a place for one, whether or not it was filled. */
    slots,
    /**
     * Puts a file in a file field and waits for the form to show its name. Only then does it count
     * as uploaded: a field that takes a file and shows nothing has not been proven to hold it. A
     * document already on the form isn't put in twice.
     */
    async upload(label: Document, input: Locator, shownIn: Locator, file: { name: string; buffer: Buffer }): Promise<boolean> {
      if (has(label)) return true;
      await input.setInputFiles({ name: file.name, mimeType: "application/pdf", buffer: file.buffer });
      const name = shownIn.getByText(file.name).first();
      if (!(await name.waitFor({ state: "visible", timeout: UPLOAD_MS }).then(() => true, () => false))) {
        stuck.push(label);
        return false;
      }
      answers.push({ label, value: file.name });
      placed.push({ label, shown: () => name.isVisible() });
      return true;
    },
    /** Puts the cover letter's text in a text box, for a form that asks for it that way. */
    async paste(label: Document, box: Locator, text: string): Promise<boolean> {
      if (has(label)) return true;
      await box.fill(text);
      const start = text.trim().slice(0, 40);
      const shown = async () => (await box.inputValue()).includes(start);
      if (!(await shown().catch(() => false))) {
        stuck.push(label);
        return false;
      }
      answers.push({ label, value: "Pasted into the form's text box" });
      placed.push({ label, shown });
      return true;
    },
    /** Keeps a picture of the filled form, taken before Submit. */
    async captureForm(): Promise<void> {
      formScreenshot = await shot().catch(() => null);
    },
    async done(status: FillResult["status"], reason: string, captcha = false): Promise<FillResult> {
      return {
        status, reason, answers, unanswered, screenshot: await shot().catch(() => null), formScreenshot,
        coverLetterSlot: slots.coverLetter || ctx.coverLetterPlace, ...(captcha && { captcha }),
      };
    },
    /**
     * Ends a run that must not submit. Submit is checked without being clicked, so a dry run
     * still proves the last step would work.
     */
    async dryRun(submit: Locator): Promise<FillResult> {
      // The same wait the real click gets: some forms keep Submit disabled while the resume uploads.
      const clickable = await submit.click({ trial: true, timeout: 30_000 }).then(() => true, () => false);
      return clickable
        ? this.done("dry_run", "Filled the form without submitting.")
        : this.done("failed", "The form was filled, but its Submit button couldn't be clicked.");
    },
    /** Ends a run whose submission wasn't confirmed, naming the fields the form marked wrong. */
    async unconfirmed(site: string, invalidSelector: string): Promise<FillResult> {
      const names = await invalidFields(page, invalidSelector);
      if (!names.length) return this.done("failed", `${site} didn't confirm the application.`);
      const shown = names.slice(0, 3).map((name) => `"${name}"`).join(", ");
      return this.done("failed", `The form didn't accept ${shown}${names.length > 3 ? ` and ${names.length - 3} more` : ""} when submitting.`);
    },
    /**
     * The result that stops a fill before Submit, or null when every required field is in. Questions
     * left for the user hold the job for their answers; a field the form wouldn't take is a failed
     * attempt, never a question for the user, since the answer is already known. Last, the documents:
     * the form must still show each one it was given (a site can drop an upload after taking it), and
     * a form without its resume, or without the cover letter it has a place for, is not sent.
     */
    async incomplete(): Promise<FillResult | null> {
      if (unanswered.length) {
        return this.done("needs_answers", `${unanswered.length} ${unanswered.length === 1 ? "question" : "questions"} only you can answer.`);
      }
      if (stuck.length) {
        const names = stuck.slice(0, 3).map((label) => `"${label.slice(0, 60)}"`).join(", ");
        return this.done("failed", `The form didn't take the answer for ${names}${stuck.length > 3 ? ` and ${stuck.length - 3} more` : ""}. LeoPad will try again.`);
      }
      for (const item of placed) {
        if (await item.shown().catch(() => false)) continue;
        const at = answers.findIndex((a) => a.label === item.label);
        if (at >= 0) answers.splice(at, 1);
        return this.done("failed", `The form no longer shows the ${item.label.toLowerCase()} it was given. LeoPad will try again.`);
      }
      const uploaded = (label: Document) => answers.some((a) => a.label === label);
      const problems = formProblems({
        resumeUploaded: uploaded("Resume"),
        coverLetterSlot: slots.coverLetter || ctx.coverLetterPlace,
        coverLetterExpected: ctx.coverLetter !== null,
        coverLetterUploaded: uploaded("Cover letter"),
      });
      return problems.length ? this.done("failed", `Not sent: ${problems.join(" ")}`) : null;
    },
  };
}

/** What the form calls each field it marked wrong: the field's label, or the error text itself. */
async function invalidFields(page: Page, selector: string): Promise<string[]> {
  const names = await page.locator(selector).evaluateAll((els) =>
    els.map((el) => {
      const text = (node: Element | null | undefined) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();
      if (!el.matches("input, select, textarea, button, [role=combobox]")) return text(el);
      const labelledBy = (el.getAttribute("aria-labelledby") ?? "").split(" ").map((id) => text(document.getElementById(id))).join(" ").trim();
      const id = el.getAttribute("id");
      return (
        labelledBy ||
        el.getAttribute("aria-label") ||
        (id ? text(document.querySelector(`label[for="${CSS.escape(id)}"]`)) : "") ||
        text(el.closest("fieldset")?.querySelector("legend")) ||
        text(el.closest("label"))
      );
    }),
  ).catch(() => [] as string[]);
  return [...new Set(names.map((name) => name.replace(/\s*\*$/, "").slice(0, 80)).filter(Boolean))];
}

/** A required upload or input type LeoPad has no way to provide. */
export const unsupported = (what: string) => ({ error: `This form requires "${what.slice(0, 80)}", which LeoPad can't provide. Apply to this one yourself.` });
