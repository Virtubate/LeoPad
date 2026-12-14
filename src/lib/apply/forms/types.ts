import type { Page } from "playwright-core";
import type { FormQuestion } from "@/lib/answers/rules";
import type { ApplicationProfile } from "@/lib/profile/application-profile";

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
}

/** Collects what a fill did, and builds its result with a screenshot of the form. */
export function fillReport(page: Page, formSelector: string) {
  const answers: FilledAnswer[] = [];
  const unanswered: FormQuestion[] = [];
  let formScreenshot: Buffer | null = null;
  const shot = async () => {
    const form = page.locator(formSelector).first();
    const target = (await form.isVisible().catch(() => false)) ? form : page;
    return Buffer.from(await target.screenshot({ type: "jpeg", quality: 70 }));
  };
  return {
    answers,
    unanswered,
    /** Keeps a picture of the filled form, taken before Submit. */
    async captureForm(): Promise<void> {
      formScreenshot = await shot().catch(() => null);
    },
    async done(status: FillResult["status"], reason: string, captcha = false): Promise<FillResult> {
      return { status, reason, answers, unanswered, screenshot: await shot().catch(() => null), formScreenshot, ...(captcha && { captcha }) };
    },
    /** The result when questions are left that nobody but the user can answer. */
    held(): Promise<FillResult> {
      return this.done("needs_answers", `${unanswered.length} ${unanswered.length === 1 ? "question" : "questions"} only you can answer.`);
    },
  };
}

/** A required upload or input type LeoPad has no way to provide. */
export const unsupported = (what: string) => ({ error: `This form requires "${what.slice(0, 80)}", which LeoPad can't provide. Apply to this one yourself.` });
