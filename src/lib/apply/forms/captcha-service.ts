/**
 * YesCaptcha, a paid service that answers a site's captcha away from the page and returns the
 * answer for the form to send. Used where the automated browser is always shown a picture test.
 */
const API = "https://api.yescaptcha.com";
const POLL_MS = 3000;

const apiKey = () => process.env.YESCAPTCHA_API_KEY?.trim() ?? "";

/** Whether a captcha service key is set on this copy. */
export const captchaServiceReady = (): boolean => apiKey() !== "";

interface ServiceReply {
  errorId?: number;
  errorCode?: string;
  taskId?: string;
  status?: string;
  solution?: { gRecaptchaResponse?: string };
}

async function call(path: string, body: Record<string, unknown>): Promise<ServiceReply> {
  const resp = await fetch(`${API}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ clientKey: apiKey(), ...body }),
    signal: AbortSignal.timeout(20_000),
  });
  return (await resp.json()) as ServiceReply;
}

/**
 * An hCaptcha answer for the page, or the reason there is none. Answers stop working about two
 * minutes after they're made, so ask right before the form is sent.
 */
export async function hcaptchaAnswer(pageUrl: string, siteKey: string, timeoutMs = 75_000): Promise<{ token: string } | { problem: string }> {
  if (!captchaServiceReady()) return { problem: "no captcha service key" };
  const until = Date.now() + timeoutMs;
  try {
    const made = await call("createTask", { task: { type: "HCaptchaTaskProxylessM1", websiteURL: pageUrl, websiteKey: siteKey, isInvisible: true } });
    if (made.errorId || !made.taskId) return { problem: `the service refused the request (${made.errorCode ?? "no task"})` };
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      const result = await call("getTaskResult", { taskId: made.taskId });
      if (result.errorId) return { problem: `the service couldn't answer (${result.errorCode ?? "error"})` };
      const token = result.solution?.gRecaptchaResponse;
      if (result.status === "ready") return token ? { token } : { problem: "the service returned an empty answer" };
    }
    return { problem: "the service took too long" };
  } catch (e) {
    return { problem: `the service couldn't be reached (${e instanceof Error ? e.name : "error"})` };
  }
}
