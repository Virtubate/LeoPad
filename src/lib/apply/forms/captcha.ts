import type { Page } from "playwright-core";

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
 */
export async function waitForOutcome<T extends string>(
  page: Page,
  solver: { solving: () => boolean },
  checks: Record<T, (timeout: number) => Promise<unknown>>,
  timeoutMs: number,
): Promise<T | "captcha" | "timeout"> {
  const state: { winner: T | null } = { winner: null };
  const budget = timeoutMs + SOLVER_GRACE_MS;
  for (const [name, check] of Object.entries(checks) as [T, (timeout: number) => Promise<unknown>][]) {
    check(budget).then(() => (state.winner ??= name), () => undefined);
  }
  const start = Date.now();
  let stuckSince: number | null = null;
  while (state.winner === null) {
    await page.waitForTimeout(1000).catch(() => undefined);
    if (state.winner !== null) break;
    const elapsed = Date.now() - start;
    const solving = solver.solving();
    const shown = !solving && (await captchaShown(page));
    stuckSince = shown ? (stuckSince ?? Date.now()) : null;
    if (stuckSince !== null && Date.now() - stuckSince > STUCK_MS) return "captcha";
    // Out of time. A challenge still on the page is the reason, whether or not the solver is still trying.
    if (elapsed > budget || (elapsed > timeoutMs && !solving)) return shown || (await captchaShown(page)) ? "captcha" : "timeout";
  }
  return state.winner as T;
}
