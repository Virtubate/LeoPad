/**
 * Whether this copy of LeoPad may act on the outside world: submit applications and send email.
 * Only the production deployment sets LEOPAD_LIVE=1. Every other copy (a developer's machine, a
 * preview deployment, a script) fills forms but never sends them, and sends no email, so testing
 * can't apply to a job or write to anyone, whatever database it is pointed at.
 */
export const isLive = (): boolean => process.env.LEOPAD_LIVE?.trim() === "1";

export const NOT_LIVE = "This is a test copy of LeoPad. It fills application forms but never submits them.";
