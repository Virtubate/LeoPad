/** The job boards LeoPad sends applications to. */
export const FORM_SOURCES = ["greenhouse", "ashby"] as const;
export type FormSource = (typeof FORM_SOURCES)[number];

/**
 * Boards whose forms LeoPad can fill but doesn't send to, with the reason the user is shown.
 * Lever's captcha (hCaptcha) showed a picture test to every automated browser tried, 9 of 9 in
 * December 2026. To turn a board back on, move it to FORM_SOURCES.
 */
export const PAUSED_SOURCES: Record<string, string> = {
  lever: "Lever shows a picture captcha to LeoPad's browser on every application, so these are yours to send.",
};

/**
 * Paused boards being tried again: with a captcha service key set, a person can send one of these
 * with "Apply now", one at a time. The queue still leaves them out until a real application has
 * gone through, since only the employer's site can show that the service's answers are accepted.
 */
export const TRIAL_SOURCES: readonly string[] = ["lever"];
export const TRIAL_REASON = "LeoPad is trying a new way past Lever's captcha. Send this one with Apply now on the Jobs page.";

/** The board of a job LeoPad applies to, or null for every other job. */
export function formSource(jobKey: string): FormSource | null {
  const [source, board, id] = jobKey.split(":");
  return (FORM_SOURCES as readonly string[]).includes(source) && board && id ? (source as FormSource) : null;
}
