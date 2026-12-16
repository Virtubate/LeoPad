import type { Page } from "playwright-core";
import type { ApplicationProfile } from "@/lib/profile/application-profile";
import type { FormQuestion } from "@/lib/answers/rules";
import { decodeEntities } from "@/lib/core/text";
import { pause, waitForOutcome, watchSolver } from "./captcha";
import { captchaServiceReady, hcaptchaAnswer } from "./captcha-service";
import { fillReport, unsupported, type FillContext, type FillResult, type FormAdapter } from "./types";

export function leverIds(jobKey: string): { board: string; id: string } | null {
  const [source, board, id] = jobKey.split(":");
  return source === "lever" && board && id ? { board, id } : null;
}

const applyUrl = (ids: { board: string; id: string }) =>
  `https://jobs.lever.co/${encodeURIComponent(ids.board)}/${encodeURIComponent(ids.id)}/apply`;

/** One of the posting's custom question cards, as Lever embeds it in the form page. */
interface Card {
  id: string;
  fields: { type: string; text: string; required: boolean; options?: { text: string }[] }[];
}

export interface LeverQuestion {
  /** The form input's name, e.g. "cards[<card>][field0]". */
  name: string;
  type: string;
  label: string;
  required: boolean;
  options: string[];
}

export function cardQuestions(cards: Card[]): LeverQuestion[] {
  return cards.flatMap((card) =>
    (card.fields ?? []).map((f, i) => ({
      name: `cards[${card.id}][field${i}]`,
      type: f.type,
      label: (f.text ?? "").replace(/\s+/g, " ").trim(),
      required: Boolean(f.required),
      options: (f.options ?? []).map((o) => o.text.trim()).filter(Boolean),
    })),
  );
}

const ANSWERABLE = new Set(["multiple-choice", "multiple-select", "dropdown", "text", "textarea"]);

/** The posting's required custom questions, read before any browser is opened. */
async function leverQuestions(jobKey: string): Promise<{ questions: FormQuestion[] } | { error: string }> {
  const ids = leverIds(jobKey);
  if (!ids) return { error: "Not a Lever job." };
  const resp = await fetch(applyUrl(ids), { signal: AbortSignal.timeout(20_000) });
  if (resp.status === 404) return { error: "The job is no longer open." };
  if (!resp.ok) return { error: `Lever returned HTTP ${resp.status}.` };
  const html = await resp.text();
  const cards: Card[] = [];
  for (const tag of html.match(/<input[^>]*\[baseTemplate\][^>]*>/g) ?? []) {
    const value = tag.match(/value="([^"]*)"/)?.[1];
    if (!value) continue;
    try {
      cards.push(JSON.parse(decodeEntities(value)) as Card);
    } catch {
      return { error: "Couldn't read this Lever form." };
    }
  }
  const required = cardQuestions(cards).filter((q) => q.required);
  const odd = required.find((q) => !ANSWERABLE.has(q.type));
  if (odd) return unsupported(odd.label);
  return { questions: required.map((q) => ({ label: q.label, options: q.options })) };
}

/** Lever's built-in fields and how the answer rules know them. */
const STANDARD: Record<string, string> = {
  name: "Full name",
  email: "Email",
  phone: "Phone",
  location: "Current location",
  org: "Current company",
};

const css = (s: string) => JSON.stringify(s);

/** Lever only keeps a location picked from its suggestions, which appear as the city is typed. */
async function chooseLocation(page: Page, profile: ApplicationProfile): Promise<string | null> {
  const { city, state } = profile.contact;
  if (!city) return null;
  const input = page.locator("#location-input");
  await input.click();
  await input.pressSequentially(city, { delay: 50 });
  const options = page.locator(".dropdown-location:visible");
  if (!(await options.first().waitFor({ timeout: 8000 }).then(() => true, () => false))) {
    await input.fill("");
    return null;
  }
  const texts = (await options.allTextContents()).map((t) => t.trim());
  const lowerState = state.trim().toLowerCase();
  const matches = texts.filter((t) => t.toLowerCase().startsWith(`${city.toLowerCase()},`));
  const pick = matches.find((t) => lowerState && t.toLowerCase().includes(lowerState)) ?? matches[0];
  if (!pick) {
    await input.fill("");
    return null;
  }
  await options.nth(texts.indexOf(pick)).click();
  return pick;
}

/** Fills a Lever application form; submits it when ctx.submit is set. */
async function fillLever(page: Page, jobKey: string, ctx: FillContext): Promise<FillResult> {
  const ids = leverIds(jobKey)!;
  const report = fillReport(page, "form#application-form, form", ctx);
  const { answers, unanswered } = report;
  const done = report.done.bind(report);
  /** A built-in field is known by its standard name first, then by the label this form gives it. */
  const builtIn = async (name: string, label: string, required: boolean) =>
    (await ctx.answer({ label: name, options: [] }, false)) ?? (await ctx.answer({ label, options: [] }, required));

  const solver = watchSolver(page);
  await page.goto(applyUrl(ids), { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.locator('input[name="name"]').waitFor({ timeout: 30_000 });
  const cookies = page.getByRole("button", { name: /^dismiss$/i }).first();
  if (await cookies.isVisible().catch(() => false)) await cookies.click().catch(() => undefined);

  // Lever reads the uploaded resume and fills the contact fields from it, so the resume goes first.
  const upload = page.locator("#resume-upload-input");
  if (await upload.count()) {
    await upload.setInputFiles({ name: ctx.resume.name, mimeType: "application/pdf", buffer: ctx.resume.buffer });
    await page.locator(".resume-upload-success, .resume-upload-working").first().waitFor({ state: "visible", timeout: 10_000 }).catch(() => undefined);
    await page.locator(".resume-upload-working").waitFor({ state: "hidden", timeout: 45_000 }).catch(() => undefined);
    if (!(await page.locator(".resume-upload-success").isVisible().catch(() => false))) {
      return done("failed", "Lever didn't accept the resume upload.");
    }
    await page.waitForTimeout(1500);
    answers.push({ label: "Resume", value: ctx.resume.name });
  }

  const labelOf = (name: string) =>
    page.evaluate((n) => {
      const input = document.querySelector(`[name="${CSS.escape(n)}"]`);
      const text = input?.closest("li")?.querySelector(".application-label")?.textContent ?? "";
      return text.replace(/✱/g, "").replace(/\s+/g, " ").trim();
    }, name);

  for (const [name, fallback] of Object.entries(STANDARD)) {
    await pause(page);
    const input = page.locator(`input[name="${name}"]`);
    if (!(await input.count())) continue;
    const label = (await labelOf(name)) || fallback;
    const required = (await input.getAttribute("required")) !== null;
    const value = name === "location" ? await chooseLocation(page, ctx.profile) : await builtIn(fallback, label, required);
    if (!value) {
      if (required) unanswered.push({ label, options: [] });
      continue;
    }
    if (name !== "location") await input.fill(value);
    answers.push({ label, value });
  }

  for (const input of await page.locator('input[name^="urls["]').all()) {
    const name = (await input.getAttribute("name")) ?? "";
    const site = name.slice(5, -1);
    const label = (await labelOf(name)) || `${site} URL`;
    const required = (await input.getAttribute("required")) !== null;
    const value = await builtIn(site, label, required);
    if (value) {
      await input.fill(value);
      answers.push({ label, value });
    } else if (required) {
      unanswered.push({ label, options: [] });
    }
  }

  const cards = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLInputElement>('input[name$="[baseTemplate]"]')).map((el) => el.value),
  );
  for (const q of cardQuestions(cards.map((c) => JSON.parse(c) as Card))) {
    await pause(page);
    if (!ANSWERABLE.has(q.type)) {
      if (q.required) return done("failed", unsupported(q.label).error);
      continue;
    }
    const value = await ctx.answer({ label: q.label, options: q.options }, q.required);
    if (!value) {
      if (q.required) unanswered.push({ label: q.label, options: q.options });
      continue;
    }
    if (q.type === "multiple-choice" || q.type === "multiple-select") {
      await page.locator(`input[name=${css(q.name)}][value=${css(value)}]`).check();
    } else if (q.type === "dropdown") {
      await page.locator(`select[name=${css(q.name)}]`).selectOption({ label: value });
    } else {
      await page.locator(`[name=${css(q.name)}]`).fill(value);
    }
    answers.push({ label: q.label, value });
  }

  for (const select of await page.locator('select[name^="eeo["]').all()) {
    const name = (await select.getAttribute("name")) ?? "";
    const label = (await labelOf(name)) || name.slice(4, -1);
    const options = (await select.locator("option").evaluateAll((els) =>
      (els as HTMLOptionElement[]).filter((o) => o.value).map((o) => o.textContent?.trim() ?? ""),
    )).filter(Boolean);
    const required = (await select.getAttribute("required")) !== null;
    const value = await ctx.answer({ label, options }, required);
    if (value) {
      await select.selectOption({ label: value });
      answers.push({ label, value });
    } else if (required) {
      unanswered.push({ label, options });
    }
  }

  const incomplete = await report.incomplete();
  if (incomplete) return incomplete;
  // The page also holds a hidden submit button that belongs to the captcha, so only a visible one counts.
  const submit = page.locator("#btn-submit:visible, button[type=submit]:visible").first();
  if (!ctx.submit) return report.dryRun(submit);

  await report.captureForm();
  if (captchaServiceReady()) {
    // Lever's page sends the form straight away when its captcha field already holds an answer,
    // and only starts its own captcha, which always shows this browser a picture test, when the field is empty.
    const siteKey = await page.locator("#h-captcha[data-sitekey], [data-sitekey]").first().getAttribute("data-sitekey").catch(() => null);
    const answer = siteKey ? await hcaptchaAnswer(page.url(), siteKey) : { problem: "the form shows no captcha key" };
    if ("problem" in answer) {
      console.error("lever captcha:", jobKey, answer.problem);
      return done("failed", "Lever's captcha couldn't be cleared this time. LeoPad will try again.", true);
    }
    const placed = await page.locator("#hcaptchaResponseInput").evaluate((el, token) => {
      (el as HTMLInputElement).value = token;
      return (el as HTMLInputElement).value === token;
    }, answer.token).catch(() => false);
    if (!placed) return done("failed", "Lever's form has changed and LeoPad couldn't give it the captcha answer. LeoPad will try again.", true);
  }
  await pause(page, 1000, 2000);
  await submit.click();
  const outcome = await waitForOutcome(page, solver, {
    thanks: (timeout) => page.waitForURL(/\/thanks/, { timeout }),
    confirmed: (timeout) => page.getByText(/application submitted|thank you for applying/i).first().waitFor({ timeout }),
  }, 45_000);
  if (outcome === "thanks" || outcome === "confirmed") return done("submitted", "Lever confirmed the application.");
  if (outcome === "captcha") return done("failed", "Lever showed a captcha the automated browser couldn't pass. Apply to this one yourself.", true);
  const error = (await page.locator(".error-message:visible, .application-error:visible").first().textContent().catch(() => null))?.trim();
  return done("failed", error ? `Lever said: ${error.slice(0, 200)}` : "Lever didn't confirm the application.");
}

export const lever: FormAdapter = { questions: leverQuestions, fill: fillLever };
