import { formSource, TRIAL_SOURCES } from "@/lib/apply/form-sources";
import { captchaServiceReady } from "./captcha-service";
import { ashby } from "./ashby";
import { greenhouse } from "./greenhouse";
import { lever } from "./lever";
import type { FormAdapter } from "./types";

const ADAPTERS: Record<string, FormAdapter> = { greenhouse, ashby, lever };

/** The adapter for a job LeoPad applies to, or null when it doesn't send applications on that site. */
export function formAdapter(jobKey: string): FormAdapter | null {
  const source = formSource(jobKey);
  return source ? ADAPTERS[source] : null;
}

/** The paused boards a person may send to with "Apply now" on this copy (see TRIAL_SOURCES). */
export const trialSources = (): string[] => (captchaServiceReady() ? [...TRIAL_SOURCES] : []);

/** The adapter for a job one person asked to send now: a board LeoPad applies to, or one on trial. */
export function sendAdapter(jobKey: string): FormAdapter | null {
  return formAdapter(jobKey) ?? (trialSources().includes(jobKey.split(":")[0]) ? fillAdapter(jobKey) : null);
}

/** The adapter for any form LeoPad can fill, paused boards included. For checking forms, never for applying. */
export function fillAdapter(jobKey: string): FormAdapter | null {
  const [source, board, id] = jobKey.split(":");
  return board && id ? ADAPTERS[source] ?? null : null;
}
