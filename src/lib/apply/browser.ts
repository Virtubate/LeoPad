import "server-only";
import { chromium, type Browser } from "playwright-core";

export interface RemoteBrowser {
  browser: Browser;
  sessionId: string | null;
  close: () => Promise<void>;
}

export function browserAvailable(): boolean {
  return Boolean(process.env.BROWSERBASE_API_KEY?.trim()) || process.env.NODE_ENV === "development";
}

/**
 * A cloud browser from Browserbase when BROWSERBASE_API_KEY is set; on a local dev server,
 * a local headless Chromium instead. `proxies` routes it through Browserbase's residential
 * proxies, which captchas trust more than a data-center address.
 */
export async function openBrowser(options: { proxies?: boolean } = {}): Promise<RemoteBrowser> {
  const apiKey = process.env.BROWSERBASE_API_KEY?.trim();
  if (!apiKey) {
    if (process.env.NODE_ENV !== "development") throw new Error("BROWSERBASE_API_KEY is not set.");
    const browser = await chromium.launch();
    return { browser, sessionId: null, close: () => browser.close() };
  }
  const resp = await fetch("https://api.browserbase.com/v1/sessions", {
    method: "POST",
    headers: { "X-BB-API-Key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      timeout: 600,
      browserSettings: { solveCaptchas: true, viewport: { width: 1280, height: 900 } },
      ...(options.proxies ? { proxies: true } : {}),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!resp.ok) throw new Error(`Browserbase returned HTTP ${resp.status}`);
  const session = (await resp.json()) as { id: string; connectUrl: string };
  const browser = await chromium.connectOverCDP(session.connectUrl);
  return {
    browser,
    sessionId: session.id,
    close: async () => {
      await browser.close().catch(() => undefined);
      await fetch(`https://api.browserbase.com/v1/sessions/${session.id}`, {
        method: "POST",
        headers: { "X-BB-API-Key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ status: "REQUEST_RELEASE" }),
      }).catch(() => undefined);
    },
  };
}
