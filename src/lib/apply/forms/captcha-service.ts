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

type Answer = { token: string } | { problem: string };

/** Hands the service one captcha and waits for its answer, or for the reason there is none. */
async function solve(task: Record<string, unknown>, timeoutMs: number): Promise<Answer> {
  if (!captchaServiceReady()) return { problem: "no captcha service key" };
  const until = Date.now() + timeoutMs;
  try {
    const made = await call("createTask", { task });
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

/**
 * An hCaptcha answer for the page, or the reason there is none. Answers stop working about two
 * minutes after they're made, so ask right before the form is sent.
 */
export function hcaptchaAnswer(pageUrl: string, siteKey: string, timeoutMs = 75_000): Promise<Answer> {
  return solve({ type: "HCaptchaTaskProxylessM1", websiteURL: pageUrl, websiteKey: siteKey, isInvisible: true }, timeoutMs);
}

/**
 * An answer for Google's invisible reCAPTCHA (the Enterprise kind a page runs on Submit with an
 * action name), or the reason there is none. Like any such answer it lasts about two minutes.
 * The service has two routes for this captcha; the second is asked when the first gives nothing.
 */
export async function recaptchaAnswer(pageUrl: string, siteKey: string, action: string, timeoutMs = 40_000): Promise<Answer> {
  const until = Date.now() + timeoutMs;
  const task = { websiteURL: pageUrl, websiteKey: siteKey, pageAction: action };
  const first = await solve({ type: "RecaptchaV3EnterpriseTask", ...task }, Math.min(timeoutMs, 25_000));
  const left = until - Date.now();
  if ("token" in first || left < 10_000) return first;
  return solve({ type: "RecaptchaV3EnterpriseTaskM1", ...task }, left);
}
