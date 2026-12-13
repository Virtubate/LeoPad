import type { Page } from "playwright-core";
import type { ApplicationProfile } from "../application-profile";
import type { FormQuestion } from "../answers";
import { formSource, type FormSource } from "../form-sources";
import { applyAshby, precheckAshby } from "./ashby";
import { applyGreenhouse, precheckGreenhouse, type FillContext, type FillResult } from "./greenhouse";
import { applyLever, precheckLever } from "./lever";

const FORMS: Record<FormSource, {
  precheck: (jobKey: string, profile: ApplicationProfile, saved: Map<string, string>, company?: string) => Promise<{ unanswered: FormQuestion[] } | { error: string }>;
  apply: (page: Page, jobKey: string, ctx: FillContext) => Promise<FillResult>;
}> = {
  greenhouse: { precheck: precheckGreenhouse, apply: applyGreenhouse },
  ashby: { precheck: precheckAshby, apply: applyAshby },
  lever: { precheck: precheckLever, apply: applyLever },
};

export function precheckForm(jobKey: string, profile: ApplicationProfile, saved: Map<string, string>, company?: string) {
  const source = formSource(jobKey);
  return source ? FORMS[source].precheck(jobKey, profile, saved, company) : Promise.resolve({ error: "LeoPad can't fill this job's form." });
}

export function fillForm(page: Page, jobKey: string, ctx: FillContext): Promise<FillResult> {
  return FORMS[formSource(jobKey)!].apply(page, jobKey, ctx);
}
