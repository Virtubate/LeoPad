import type { Page } from "playwright-core";
import { degreeOption, disciplineOption, schoolOption, schoolQueries, type FormQuestion } from "@/lib/answers/rules";
import { isCoverLetterPlace } from "@/lib/apply/checklist";
import { decodeEntities } from "@/lib/core/text";
import { pause, recaptchaRescue, RESCUED, waitForOutcome, watchSolver } from "./captcha";
import { fillReport, unsupported, type FillContext, type FillResult, type FormAdapter } from "./types";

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

/** The job's required questions from Greenhouse's public API, so they can be answered before any browser is opened. */
async function greenhouseQuestions(jobKey: string): Promise<{ questions: FormQuestion[] } | { error: string }> {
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
  const questions: FormQuestion[] = [];
  for (const q of all) {
    if (!q.required || q.fields.every((f) => SKIP_FIELDS.has(f.name) || f.type === "input_hidden")) continue;
    const label = decodeEntities(q.label).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    // A text box for the cover letter gets the letter, so it isn't a question for the answer engine.
    if (q.fields.some((f) => f.type === "textarea") && isCoverLetterPlace({ kind: "longText", label })) continue;
    questions.push({ label, options: q.fields.flatMap((f) => (f.values ?? []).map((v) => decodeEntities(v.label))) });
  }
  return { questions };
}

interface DomField {
  id: string;
  kind: "text" | "textarea" | "combobox" | "file" | "checkbox" | "checkbox-group";
  label: string;
  required: boolean;
  options: string[];
}

async function readFields(page: Page): Promise<DomField[]> {
  return page.evaluate(() => {
    const clean = (s: string | null | undefined) => (s ?? "").replace(/\*/g, "").replace(/\s+/g, " ").trim();
    const out: {
      id: string; kind: "text" | "textarea" | "combobox" | "file" | "checkbox" | "checkbox-group"; label: string; required: boolean; options: string[];
    }[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input[id], textarea[id]"))) {
      if (el.id.startsWith("iti-") || el.id.startsWith("g-recaptcha") || el.type === "hidden" || el.type === "checkbox") continue;
      // A file field's own label only says "Attach"; what it is for is in the heading of its group.
      const heading = el.type === "file" ? document.getElementById(`upload-label-${el.id}`)?.textContent : null;
      const label = clean(heading || document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent || el.getAttribute("aria-label"));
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
    // A lone checkbox is a yes or no question, usually a consent ("By checking this box, I consent to...").
    for (const box of Array.from(document.querySelectorAll<HTMLInputElement>("input[type=checkbox][id]"))) {
      if (box.closest("fieldset")) continue;
      const label = clean(document.querySelector(`label[for="${CSS.escape(box.id)}"]`)?.textContent || box.closest("label")?.textContent);
      out.push({ id: box.id, kind: "checkbox", label, required: box.required || box.getAttribute("aria-required") === "true", options: ["Yes", "No"] });
    }
    return out;
  });
}

// The phone field's country picker keeps a hidden list of role=option items in the page.
const OPTION = '[role="option"]:visible';
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function comboboxOptions(page: Page, id: string, typed?: string): Promise<string[]> {
  const input = page.locator(`[id="${id}"]`);
  const options = page.locator(OPTION);
  let texts: string[] = [];
  // The first click on a page sometimes only focuses the field, so an empty list gets one more try.
  for (let attempt = 0; attempt < 2 && !texts.length; attempt++) {
    await input.click();
    if (typed) await input.fill(typed);
    await options.first().waitFor({ timeout: attempt ? 3000 : 5000 }).catch(() => undefined);
    texts = (await options.allTextContents()).map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
    await page.keyboard.press("Escape");
  }
  return texts;
}

/** What the combobox shows as its selection (a value, chips, or the placeholder); null when the page gives no way to tell. */
function comboboxText(page: Page, id: string): Promise<string | null> {
  return page.evaluate((fieldId) => document.getElementById(fieldId)?.closest('[class*="select__control"]')?.textContent ?? null, id);
}

/**
 * Picks an option: first by typing, which narrows long lists, then from the open list, for a
 * combobox that doesn't filter as typed. True only when the selection the form shows changed,
 * since a click can land without selecting anything.
 */
async function chooseCombobox(page: Page, id: string, value: string, typed = value): Promise<boolean> {
  const input = page.locator(`[id="${id}"]`);
  const wanted = page.locator(OPTION, { hasText: new RegExp(`^\\s*${escapeRegex(value)}`, "i") }).first();
  const before = await comboboxText(page, id);
  for (const text of [typed, ""]) {
    try {
      await input.click();
      await input.fill(text);
      await wanted.waitFor({ timeout: text ? 8000 : 4000 });
      await wanted.click({ timeout: 4000 });
      const after = await comboboxText(page, id);
      if (after === null || after !== before) return true;
    } catch {
      // Falls through to the next way of picking it.
    }
    await page.keyboard.press("Escape").catch(() => undefined);
  }
  return false;
}

/**
 * Greenhouse's employment and education sections ("company-name-0", "school--0", ...): the first
 * employment row is the current job, education rows follow the profile's order. Returns null for
 * other fields; `value` is null when the profile can't fill it.
 */
async function fillHistoryField(page: Page, field: DomField, ctx: FillContext): Promise<{ label: string; value: string | null } | null> {
  const employment = field.id.match(/^(company-name|title|start-date-month|start-date-year|end-date-month|end-date-year)-(\d+)$/);
  const education = field.id.match(/^(school|degree|discipline)--(\d+)$/);
  if (!employment && !education) return null;
  const { background } = ctx.profile;
  const fill = async (value: string) => {
    await page.locator(`[id="${field.id}"]`).fill(value);
    return value;
  };

  if (employment) {
    const [, part, index] = employment;
    const label = `Current job: ${part.replace(/-/g, " ")}`;
    if (index !== "0") return { label, value: null };
    switch (part) {
      case "company-name":
        return { label, value: background.currentEmployer ? await fill(background.currentEmployer) : null };
      case "title":
        return { label, value: background.currentTitle ? await fill(background.currentTitle) : null };
      case "start-date-month":
        return { label, value: ctx.currentStart && (await chooseCombobox(page, field.id, ctx.currentStart.month)) ? ctx.currentStart.month : null };
      case "start-date-year":
        return { label, value: ctx.currentStart ? await fill(ctx.currentStart.year) : null };
      default: {
        // The current job has no end date; ticking "Current role" removes the end-date fields.
        const current = page.locator('[id="current-role-0_1"]');
        if (await current.count()) {
          if (await current.isChecked()) return { label: `${label} (current role)`, value: "none" };
          await current.check();
          return { label: "Current role", value: "Yes" };
        }
        return { label, value: null };
      }
    }
  }

  const [, part, index] = education!;
  const label = `Education ${Number(index) + 1}: ${part}`;
  const ed = background.education[Number(index)];
  if (!ed) return { label, value: null };
  if (part === "school") {
    for (const query of schoolQueries(ed.school)) {
      const choice = schoolOption(ed.school, await comboboxOptions(page, field.id, query));
      if (choice && (await chooseCombobox(page, field.id, choice, query))) return { label, value: choice };
    }
    for (const other of ["0 - Other", "Other"]) if (await chooseCombobox(page, field.id, other, "Other")) return { label, value: `${other} (${ed.school})` };
    return { label, value: null };
  }
  const options = await comboboxOptions(page, field.id);
  const choice = part === "degree" ? degreeOption(ed.degree, options) : disciplineOption(ed.field, options, ed.degree);
  return { label, value: choice && (await chooseCombobox(page, field.id, choice)) ? choice : null };
}

const CONFIRMED = /thank you for (applying|your application|your interest)|application (has been )?(submitted|received)|we('ve| have) received your application/i;
const CODE_PROMPT = /(security|verification) code/i;

/** Fills a Greenhouse application form; submits it when ctx.submit is set. */
async function fillGreenhouse(page: Page, jobKey: string, ctx: FillContext): Promise<FillResult> {
  const ids = greenhouseIds(jobKey)!;
  const report = fillReport(page, "form#application-form, form", ctx);
  const { answers, unanswered, stuck } = report;
  const done = report.done.bind(report);

  const solver = watchSolver(page);
  await page.goto(
    `https://job-boards.greenhouse.io/embed/job_app?for=${encodeURIComponent(ids.board)}&token=${encodeURIComponent(ids.id)}`,
    { waitUntil: "domcontentloaded", timeout: 45_000 },
  );
  await page.locator("#first_name").waitFor({ timeout: 30_000 });
  // The form is drawn before its scripts take over; what is typed or picked before that is lost.
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);

  // Some questions only appear after another is answered (race after "Hispanic/Latino?"),
  // so the form is read again until no new fields show up.
  const seen = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const fresh = (await readFields(page)).filter((f) => !seen.has(f.id));
    if (!fresh.length) break;
    for (const field of fresh) {
      seen.add(field.id);
      await pause(page, 150, 450);
      const label = field.label;
      if (field.kind === "file") {
        const forLetter = field.id === "cover_letter" || isCoverLetterPlace({ kind: "file", label });
        if (forLetter) report.slots.coverLetter = true;
        // The form swaps the file field for the file's name once it has the file.
        const input = page.locator(`[id="${field.id}"]`);
        const group = page.locator(`[role="group"][aria-labelledby="upload-label-${field.id}"]`);
        const shownIn = (await group.count()) ? group : page.locator("form").first();
        if (field.id === "resume") {
          await report.upload("Resume", input, shownIn, ctx.resume);
        } else if (forLetter && ctx.coverLetter) {
          await report.upload("Cover letter", input, shownIn, ctx.coverLetter);
        } else if (forLetter && field.required) {
          return done("failed", "This form requires a cover letter. Turn on resume tailoring so LeoPad writes one.");
        } else if (field.required) {
          return done("failed", unsupported(label || field.id).error);
        }
        continue;
      }
      if (field.kind === "textarea" && isCoverLetterPlace({ kind: "longText", label })) {
        report.slots.coverLetter = true;
        if (ctx.coverLetter) {
          await report.paste("Cover letter", page.locator(`[id="${field.id}"]`), ctx.coverLetter.text);
          continue;
        }
      }
      if (field.id === "country") {
        const country = ctx.profile.contact.country || "United States";
        if (await chooseCombobox(page, field.id, country)) answers.push({ label: "Country", value: country });
        else if (field.required) stuck.push("Country");
        continue;
      }
      if (field.id === "candidate-location") {
        const city = ctx.profile.contact.city;
        const place = [city, ctx.profile.contact.state].filter(Boolean).join(", ");
        if (city && (await chooseCombobox(page, field.id, city, place))) answers.push({ label: "Location", value: place });
        else if (field.required) stuck.push(label || "Location");
        continue;
      }
      if (field.kind === "checkbox") {
        // Optional boxes (newsletters, talent pools) stay unticked.
        if (!field.required) continue;
        const value = await ctx.answer({ label, options: field.options }, true);
        if (value === "Yes") {
          await page.locator(`[id="${field.id}"]`).check();
          answers.push({ label, value: "Checked" });
        } else if (value === null) {
          unanswered.push({ label, options: field.options });
        } else {
          return done("failed", `This form can't be sent without ticking "${label.slice(0, 100)}", and your answer to it is No. Apply to this one yourself.`);
        }
        continue;
      }
      const section = await fillHistoryField(page, field, ctx);
      if (section) {
        if (section.value) answers.push({ label: section.label, value: section.value });
        else if (field.required) unanswered.push({ label: section.label, options: [] });
        continue;
      }
      if (field.kind === "checkbox-group") {
        const value = await ctx.answer({ label, options: field.options }, field.required);
        if (value) {
          await page.getByLabel(value, { exact: true }).check();
          answers.push({ label, value });
        } else if (field.required) {
          unanswered.push({ label, options: field.options });
        }
        continue;
      }
      const options = field.kind === "combobox" ? await comboboxOptions(page, field.id) : [];
      const value = await ctx.answer({ label, options }, field.required);
      if (!value) {
        if (field.required) unanswered.push({ label, options });
        continue;
      }
      if (field.kind === "combobox") {
        if (await chooseCombobox(page, field.id, value)) answers.push({ label, value });
        else if (field.required) stuck.push(label);
      } else {
        await page.locator(`[id="${field.id}"]`).fill(value);
        answers.push({ label, value });
      }
    }
  }

  const incomplete = await report.incomplete();
  if (incomplete) return incomplete;
  const submit = page.getByRole("button", { name: /submit application/i });
  if (!ctx.submit) return report.dryRun(submit);

  await report.captureForm();
  const rescue = await recaptchaRescue(page, jobKey);
  await pause(page, 1000, 2000);
  const submittedAt = new Date();
  await submit.click();
  for (let step = 0; step < 2; step++) {
    const outcome = await waitForOutcome(page, solver, {
      url: (timeout) => page.waitForURL(/confirmation/i, { timeout }),
      confirmed: (timeout) => page.getByText(CONFIRMED).first().waitFor({ timeout }),
      code: (timeout) => page.getByText(CODE_PROMPT).first().waitFor({ timeout }),
    }, 45_000, step === 0 ? rescue : undefined);
    if (outcome === "url" || outcome === "confirmed") {
      return done("submitted", rescue?.used() ? `Greenhouse confirmed the application. ${RESCUED}` : "Greenhouse confirmed the application.");
    }
    if (outcome === "captcha") return done("failed", "Greenhouse showed a picture captcha the automated browser couldn't pass. Apply to this one yourself.", true);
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
  return report.unconfirmed("Greenhouse", '[aria-invalid="true"]');
}

export const greenhouse: FormAdapter = { questions: greenhouseQuestions, fill: fillGreenhouse };
