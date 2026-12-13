import type { Page } from "playwright-core";
import type { ApplicationProfile } from "../application-profile";
import { resolveAnswer, type FormQuestion } from "../answers";
import { decodeEntities } from "../text";
import { pause, waitForOutcome, watchSolver } from "./captcha";
import type { FillContext, FillResult, FilledAnswer } from "./greenhouse";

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

function answerFor(q: LeverQuestion, profile: ApplicationProfile, savedAnswers: Map<string, string>, company: string): string | null {
  if (!ANSWERABLE.has(q.type)) return null;
  return resolveAnswer({ label: q.label, options: q.options }, profile, savedAnswers, company);
}

/** Checks the posting's custom questions before any browser is opened. */
export async function precheckLever(
  jobKey: string,
  profile: ApplicationProfile,
  savedAnswers: Map<string, string>,
  company = "",
): Promise<{ unanswered: FormQuestion[] } | { error: string }> {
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
  const unanswered = cardQuestions(cards)
    .filter((q) => q.required && answerFor(q, profile, savedAnswers, company) === null)
    .map((q) => ({ label: q.label, options: q.options }));
  return { unanswered };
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

/** Fills a Lever application form from the profile; submits it when ctx.submit is set. */
export async function applyLever(page: Page, jobKey: string, ctx: FillContext): Promise<FillResult> {
  const ids = leverIds(jobKey)!;
  const answers: FilledAnswer[] = [];
  const unanswered: FormQuestion[] = [];
  const shot = async () => {
    const form = page.locator("form#application-form, form").first();
    const target = (await form.isVisible().catch(() => false)) ? form : page;
    return Buffer.from(await target.screenshot({ type: "jpeg", quality: 70 }));
  };
  let formScreenshot: Buffer | null = null;
  const done = async (status: FillResult["status"], reason: string): Promise<FillResult> => ({
    status, reason, answers, unanswered, screenshot: await shot().catch(() => null), formScreenshot,
  });
  const resolve = (label: string, options: string[] = []) => resolveAnswer({ label, options }, ctx.profile, ctx.savedAnswers, ctx.company);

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
    const value = name === "location" ? await chooseLocation(page, ctx.profile) : resolve(fallback) ?? resolve(label);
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
    const value = resolve(site) ?? resolve(label);
    if (value) {
      await input.fill(value);
      answers.push({ label, value });
    } else if ((await input.getAttribute("required")) !== null) {
      unanswered.push({ label, options: [] });
    }
  }

  const cards = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLInputElement>('input[name$="[baseTemplate]"]')).map((el) => el.value),
  );
  for (const q of cardQuestions(cards.map((c) => JSON.parse(c) as Card))) {
    await pause(page);
    const value = answerFor(q, ctx.profile, ctx.savedAnswers, ctx.company);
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
    const value = resolve(label, options);
    if (value) {
      await select.selectOption({ label: value });
      answers.push({ label, value });
    } else if ((await select.getAttribute("required")) !== null) {
      unanswered.push({ label, options });
    }
  }

  if (unanswered.length) return done("needs_answers", `${unanswered.length} questions your answers don't cover.`);
  if (!ctx.submit) return done("dry_run", "Filled the form without submitting.");

  formScreenshot = await shot().catch(() => null);
  await pause(page, 1000, 2000);
  await page.locator("#btn-submit, button[type=submit]").first().click();
  const outcome = await waitForOutcome(page, solver, {
    thanks: (timeout) => page.waitForURL(/\/thanks/, { timeout }),
    confirmed: (timeout) => page.getByText(/application submitted|thank you for applying/i).first().waitFor({ timeout }),
  }, 45_000);
  if (outcome === "thanks" || outcome === "confirmed") return done("submitted", "Lever confirmed the application.");
  if (outcome === "captcha") return { ...(await done("failed", "Lever showed a captcha the automated browser couldn't pass. Apply to this one yourself.")), captcha: true };
  const error = (await page.locator(".error-message:visible, .application-error:visible").first().textContent().catch(() => null))?.trim();
  return done("failed", error ? `Lever said: ${error.slice(0, 200)}` : "Lever didn't confirm the application.");
}
