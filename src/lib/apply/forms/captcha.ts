import type { Page } from "playwright-core";
import { captchaServiceReady, recaptchaAnswer } from "./captcha-service";

/** A picture or puzzle challenge from reCAPTCHA or hCaptcha that is showing on the page. */
export async function captchaShown(page: Page): Promise<boolean> {
  const challenges = page.locator('iframe[src*="recaptcha"][src*="bframe"], iframe[src*="hcaptcha"][title*="challenge" i]');
  for (const frame of await challenges.all()) {
    if (await frame.isVisible().catch(() => false)) {
      const box = await frame.boundingBox().catch(() => null);
      if (box && box.width > 50 && box.height > 50) return true;
    }
  }
  return false;
}

/** Browserbase logs these to the page console while its captcha solver works. */
export function watchSolver(page: Page): { solving: () => boolean } {
  let solving = false;
  page.on("console", (message) => {
    const text = message.text();
    if (text === "browserbase-solving-started") solving = true;
    else if (text === "browserbase-solving-finished" || text === "browserbase-solving-errored") solving = false;
  });
  return { solving: () => solving };
}

/** A short, uneven pause between form fields, the pace of someone filling the form in. */
export function pause(page: Page, min = 250, max = 700): Promise<void> {
  return page.waitForTimeout(min + Math.random() * (max - min));
}

/** What the page keeps while LeoPad stands by for its reCAPTCHA: what the form asked for, and the way to hand it an answer. */
interface Standby {
  asked: { siteKey: string; action: string } | null;
  give: ((token: string) => void) | null;
}
type StandbyWindow = Window & {
  __captchaStandby?: Standby;
  grecaptcha?: { enterprise?: { execute?: (siteKey: string, options?: { action?: string }) => Promise<string> } };
};

/** Added to the result of an application that went out with the service's answer, so these can be counted. */
export const RESCUED = "The captcha service cleared a picture test on the way.";

/** The captcha service standing by for a form: `run` answers a picture test that has come up. */
export interface CaptchaRescue {
  /** Gets an answer from the service and hands it to the form. True when the form took it. */
  run: () => Promise<boolean>;
  /** Whether the form was sent with the service's answer. */
  used: () => boolean;
}

/**
 * Stands by for the invisible reCAPTCHA a form runs on Submit, on Greenhouse and Ashby. The form
 * asks Google for an answer and waits; a browser Google trusts gets one at once, and nothing here
 * changes that. When Google shows a picture test instead, `run` gets the answer from the captcha
 * service and gives it to the waiting form, which then sends itself as it would have.
 * Call right before Submit. Undefined when no service key is set or the page has no such captcha.
 */
export async function recaptchaRescue(page: Page, jobKey: string): Promise<CaptchaRescue | undefined> {
  if (!captchaServiceReady()) return undefined;
  const standing = await page.evaluate(() => {
    const w = window as StandbyWindow;
    const api = w.grecaptcha?.enterprise;
    if (!api?.execute) return false;
    if (w.__captchaStandby) return true;
    const state: Standby = { asked: null, give: null };
    const original = api.execute;
    const ask = original.bind(api);
    api.execute = (siteKey, options) => {
      state.asked = { siteKey, action: options?.action ?? "" };
      return Promise.race([ask(siteKey, options), new Promise<string>((resolve) => (state.give = resolve))]);
    };
    w.__captchaStandby = state;
    // False when the page didn't let its captcha be stood in for.
    return api.execute !== original;
  }).catch(() => false);
  if (!standing) return undefined;

  let used = false;
  return {
    used: () => used,
    async run() {
      const asked = await page.evaluate(() => (window as StandbyWindow).__captchaStandby?.asked ?? null).catch(() => null);
      if (!asked) return false;
      const answer = await recaptchaAnswer(page.url(), asked.siteKey, asked.action);
      if ("problem" in answer) {
        console.error("captcha rescue:", jobKey, answer.problem);
        return false;
      }
      used = await page.evaluate((token) => {
        const give = (window as StandbyWindow).__captchaStandby?.give;
        if (!give) return false;
        give(token);
        // The picture test stays up over the form otherwise, and would be in the screenshot of the result.
        for (const frame of document.querySelectorAll<HTMLElement>('iframe[src*="recaptcha"][src*="bframe"]')) {
          const box = frame.parentElement?.parentElement ?? frame;
          box.style.visibility = "hidden";
        }
        return true;
      }, answer.token).catch(() => false);
      console.log("captcha rescue:", jobKey, used ? "the form took the service's answer" : "the form was no longer waiting");
      return used;
    },
  };
}

const SOLVER_GRACE_MS = 40_000;
/**
 * How long a challenge may sit with no solver working on it before the attempt gives up. The
 * solver announces itself within a second on a captcha it can handle and never on one it can't,
 * so a longer wait only takes time from the next try.
 */
const STUCK_MS = 8_000;

/**
 * Waits after Submit for the first outcome whose check resolves. While Browserbase is solving a
 * captcha it keeps waiting a little longer; a challenge nobody is solving ends the wait early.
 * With a `rescue`, the first picture test is handed to the captcha service once, and the wait
 * carries on from the moment the form has its answer.
 */
export async function waitForOutcome<T extends string>(
  page: Page,
  solver: { solving: () => boolean },
  checks: Record<T, (timeout: number) => Promise<unknown>>,
  timeoutMs: number,
  rescue?: Pick<CaptchaRescue, "run">,
): Promise<T | "captcha" | "timeout"> {
  const state: { winner: T | null } = { winner: null };
  const budget = timeoutMs + SOLVER_GRACE_MS;
  for (const [name, check] of Object.entries(checks) as [T, (timeout: number) => Promise<unknown>][]) {
    check(budget).then(() => (state.winner ??= name), () => undefined);
  }
  const start = Date.now();
  /** When the wait for an outcome began: Submit, or the moment the service's answer went in. */
  let from = start;
  let rescued = false;
  let stuckSince: number | null = null;
  while (state.winner === null) {
    await page.waitForTimeout(1000).catch(() => undefined);
    if (state.winner !== null) break;
    const solving = solver.solving();
    let shown = !solving && !rescued && (await captchaShown(page));
    if (shown && rescue) {
      rescued = await rescue.run();
      rescue = undefined;
      if (state.winner !== null) break;
      if (rescued) {
        from = Date.now();
        shown = false;
      }
    }
    const elapsed = Date.now() - from;
    stuckSince = shown ? (stuckSince ?? Date.now()) : null;
    if (stuckSince !== null && Date.now() - stuckSince > STUCK_MS) return "captcha";
    // Out of time. A challenge still on the page is the reason, whether or not the solver is still trying.
    if (Date.now() - start > budget || (elapsed > timeoutMs && !solving)) {
      // After the service's answer the form has been sent, so a missing confirmation is never called a captcha (which is retried).
      return !rescued && (shown || (await captchaShown(page))) ? "captcha" : "timeout";
    }
  }
  return state.winner as T;
}
