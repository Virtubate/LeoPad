import type { Page } from "playwright-core";
import type { ApplicationProfile } from "../application-profile";
import { resolveAnswer, type FormQuestion } from "../answers";
import { decodeEntities } from "../text";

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
}

export interface FillContext {
  profile: ApplicationProfile;
  savedAnswers: Map<string, string>;
  resume: { name: string; buffer: Buffer };
  submit: boolean;
  /** Resolves with the code from the application inbox, or null when none arrives. */
  getCode: (since: Date) => Promise<string | null>;
}

interface ApiQuestion {
  label: string;
  required: boolean;
  fields: { name: string; type: string; values?: { label: string }[] }[];
}

export function greenhouseIds(jobKey: string): { board: string; id: string } | null {
  const [source, board, id] = jobKey.split(":");
  return source === "greenhouse" && board && id ? { board, id } : null;
}

const SKIP_FIELDS = new Set(["resume", "resume_text", "cover_letter", "cover_letter_text", "longitude", "latitude"]);

/**
 * Checks the job's questions from Greenhouse's public API before any browser is opened,
 * so a job with a question the profile can't answer costs nothing.
 */
export async function precheckGreenhouse(
  jobKey: string,
  profile: ApplicationProfile,
  savedAnswers: Map<string, string>,
): Promise<{ unanswered: FormQuestion[] } | { error: string }> {
  const ids = greenhouseIds(jobKey);
  if (!ids) return { error: "Not a Greenhouse job." };
  const resp = await fetch(
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(ids.board)}/jobs/${encodeURIComponent(ids.id)}?questions=true`,
    { signal: AbortSignal.timeout(20_000) },
  );
  if (resp.status === 404) return { error: "The job is no longer open." };
  if (!resp.ok) return { error: `Greenhouse returned HTTP ${resp.status}.` };
  const data = (await resp.json()) as {
    questions?: ApiQuestion[];
    location_questions?: ApiQuestion[];
    compliance?: { questions?: ApiQuestion[] }[];
    demographic_questions?: { questions?: { label: string; required: boolean; answer_options?: { label: string }[] }[] };
  };
  const all: ApiQuestion[] = [
    ...(data.questions ?? []),
    ...(data.location_questions ?? []),
    ...(data.compliance ?? []).flatMap((c) => c.questions ?? []),
    ...(data.demographic_questions?.questions ?? []).map((q) => ({
      label: q.label,
      required: q.required,
      fields: [{ name: "demographic", type: "multi_value_single_select", values: q.answer_options ?? [] }],
    })),
  ];
  const unanswered: FormQuestion[] = [];
  for (const q of all) {
    if (!q.required || q.fields.every((f) => SKIP_FIELDS.has(f.name) || f.type === "input_hidden")) continue;
    const label = decodeEntities(q.label).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const options = q.fields.flatMap((f) => (f.values ?? []).map((v) => decodeEntities(v.label)));
    if (resolveAnswer({ label, options }, profile, savedAnswers) === null) unanswered.push({ label, options });
  }
  return { unanswered };
}

interface DomField {
  id: string;
  kind: "text" | "textarea" | "combobox" | "file" | "checkbox-group";
  label: string;
  required: boolean;
  options: string[];
}

async function readFields(page: Page): Promise<DomField[]> {
  return page.evaluate(() => {
    const clean = (s: string | null | undefined) => (s ?? "").replace(/\*/g, "").replace(/\s+/g, " ").trim();
    const out: {
      id: string; kind: "text" | "textarea" | "combobox" | "file" | "checkbox-group"; label: string; required: boolean; options: string[];
    }[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input[id], textarea[id]"))) {
      if (el.id.startsWith("iti-") || el.id.startsWith("g-recaptcha") || el.type === "hidden" || el.type === "checkbox") continue;
      const label = clean(document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent || el.getAttribute("aria-label"));
      const required = el.getAttribute("aria-required") === "true" || el.required;
      const kind = el.type === "file" ? "file" : el.getAttribute("role") === "combobox" ? "combobox" : el.tagName === "TEXTAREA" ? "textarea" : "text";
      out.push({ id: el.id, kind, label, required, options: [] });
    }
    for (const set of Array.from(document.querySelectorAll("fieldset"))) {
      const boxes = Array.from(set.querySelectorAll<HTMLInputElement>("input[type=checkbox]"));
      if (!boxes.length) continue;
      const legend = clean(set.querySelector("legend")?.textContent);
      const options = boxes.map((b) => clean(document.querySelector(`label[for="${CSS.escape(b.id)}"]`)?.textContent || b.value));
      const required = /\*/.test(set.querySelector("legend")?.textContent ?? "") || boxes.some((b) => b.required);
      out.push({ id: boxes[0].id, kind: "checkbox-group", label: legend, required, options });
    }
    return out;
  });
}

// The phone field's country picker keeps a hidden list of role=option items in the page.
const OPTION = '[role="option"]:visible';
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function comboboxOptions(page: Page, id: string): Promise<string[]> {
  const input = page.locator(`[id="${id}"]`);
  await input.click();
  const options = page.locator(OPTION);
  await options.first().waitFor({ timeout: 5000 }).catch(() => undefined);
  const texts = (await options.allTextContents()).map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
  await page.keyboard.press("Escape");
  return texts;
}

async function chooseCombobox(page: Page, id: string, value: string, typed = value): Promise<boolean> {
  const input = page.locator(`[id="${id}"]`);
  await input.click();
  await input.fill(typed);
  const exact = page.locator(OPTION, { hasText: new RegExp(`^\\s*${escapeRegex(value)}`, "i") }).first();
  try {
    await exact.waitFor({ timeout: 8000 });
    await exact.click();
    return true;
  } catch {
    await page.keyboard.press("Escape");
    return false;
  }
}

const CONFIRMED = /thank you for (applying|your application|your interest)|application (has been )?(submitted|received)|we('ve| have) received your application/i;
const CODE_PROMPT = /(security|verification) code/i;

/** Fills a Greenhouse application form from the profile; submits it when ctx.submit is set. */
export async function applyGreenhouse(page: Page, jobKey: string, ctx: FillContext): Promise<FillResult> {
  const ids = greenhouseIds(jobKey)!;
  const answers: FilledAnswer[] = [];
  const unanswered: FormQuestion[] = [];
  const shot = async () => {
    const form = page.locator("form#application-form, form").first();
    const target = (await form.isVisible().catch(() => false)) ? form : page;
    return Buffer.from(await target.screenshot({ type: "jpeg", quality: 70 }));
  };
  const done = async (status: FillResult["status"], reason: string): Promise<FillResult> => ({
    status, reason, answers, unanswered, screenshot: await shot().catch(() => null),
  });

  await page.goto(
    `https://job-boards.greenhouse.io/embed/job_app?for=${encodeURIComponent(ids.board)}&token=${encodeURIComponent(ids.id)}`,
    { waitUntil: "domcontentloaded", timeout: 45_000 },
  );
  await page.locator("#first_name").waitFor({ timeout: 30_000 });

  for (const field of await readFields(page)) {
    const label = field.label;
    if (field.kind === "file") {
      if (field.id === "resume") {
        await page.locator('[id="resume"]').setInputFiles({ name: ctx.resume.name, mimeType: "application/pdf", buffer: ctx.resume.buffer });
        answers.push({ label: "Resume", value: ctx.resume.name });
      } else if (field.required) {
        unanswered.push({ label: label || field.id, options: [] });
      }
      continue;
    }
    if (field.id === "country") {
      const country = ctx.profile.contact.country || "United States";
      if (await chooseCombobox(page, field.id, country)) answers.push({ label: "Country", value: country });
      else if (field.required) unanswered.push({ label: "Country", options: [] });
      continue;
    }
    if (field.id === "candidate-location") {
      const city = ctx.profile.contact.city;
      const place = [city, ctx.profile.contact.state].filter(Boolean).join(", ");
      if (city && (await chooseCombobox(page, field.id, city, place))) answers.push({ label: "Location", value: place });
      else if (field.required) unanswered.push({ label: label || "Location", options: [] });
      continue;
    }
    if (field.kind === "checkbox-group") {
      const value = resolveAnswer({ label, options: field.options }, ctx.profile, ctx.savedAnswers);
      if (value) {
        await page.getByLabel(value, { exact: true }).check();
        answers.push({ label, value });
      } else if (field.required) {
        unanswered.push({ label, options: field.options });
      }
      continue;
    }
    const options = field.kind === "combobox" ? await comboboxOptions(page, field.id) : [];
    const value = resolveAnswer({ label, options }, ctx.profile, ctx.savedAnswers);
    if (!value) {
      if (field.required) unanswered.push({ label, options });
      continue;
    }
    if (field.kind === "combobox") {
      if (await chooseCombobox(page, field.id, value)) answers.push({ label, value });
      else if (field.required) unanswered.push({ label, options });
    } else {
      await page.locator(`[id="${field.id}"]`).fill(value);
      answers.push({ label, value });
    }
  }

  if (unanswered.length) return done("needs_answers", `${unanswered.length} questions your answers don't cover.`);
  if (!ctx.submit) return done("dry_run", "Filled the form without submitting.");

  const submittedAt = new Date();
  await page.getByRole("button", { name: /submit application/i }).click();
  for (let step = 0; step < 2; step++) {
    const outcome = await Promise.race([
      page.waitForURL(/confirmation/i, { timeout: 45_000 }).then(() => "confirmed"),
      page.getByText(CONFIRMED).first().waitFor({ timeout: 45_000 }).then(() => "confirmed"),
      page.getByText(CODE_PROMPT).first().waitFor({ timeout: 45_000 }).then(() => "code"),
    ]).catch(() => "timeout");
    if (outcome === "confirmed") return done("submitted", "Greenhouse confirmed the application.");
    if (outcome !== "code" || step > 0) break;
    const code = await ctx.getCode(submittedAt);
    if (!code) return done("failed", "Greenhouse asked for an email security code and none arrived in the application inbox.");
    const boxes = page.locator('input[maxlength="1"]');
    if ((await boxes.count()) > 1) {
      await boxes.first().click();
      await page.keyboard.type(code, { delay: 80 });
    } else {
      await page.locator("input[id*=code], input[name*=code]").first().fill(code);
    }
    answers.push({ label: "Email security code", value: "(from inbox)" });
    await page.getByRole("button", { name: /submit|verify/i }).first().click();
  }
  const invalid = await page.locator('[aria-invalid="true"]').count();
  return done("failed", invalid ? `The form rejected ${invalid} fields after submitting.` : "Greenhouse didn't confirm the application.");
}
