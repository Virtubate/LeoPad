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
  /** The form has a place to upload a cover letter. */
  coverLetterSlot?: boolean;
}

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
  coverLetter: { name: string; buffer: Buffer } | null;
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

/** Collects what a fill did, and builds its result with a screenshot of the form. */
export function fillReport(page: Page, formSelector: string, ctx: Pick<FillContext, "coverLetter">) {
  const answers: FilledAnswer[] = [];
  const unanswered: FormQuestion[] = [];
  const stuck: string[] = [];
  const slots = { coverLetter: false };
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
    /** Set `coverLetter` when the form has a place to upload one, whether or not it was filled. */
    slots,
    /** Keeps a picture of the filled form, taken before Submit. */
    async captureForm(): Promise<void> {
      formScreenshot = await shot().catch(() => null);
    },
    async done(status: FillResult["status"], reason: string, captcha = false): Promise<FillResult> {
      return {
        status, reason, answers, unanswered, screenshot: await shot().catch(() => null), formScreenshot,
        coverLetterSlot: slots.coverLetter, ...(captcha && { captcha }),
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
      const uploaded = (label: string) => answers.some((a) => a.label === label);
      const problems = formProblems({
        resumeUploaded: uploaded("Resume"),
        coverLetterSlot: slots.coverLetter,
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
