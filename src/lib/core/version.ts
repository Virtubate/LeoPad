/**
 * Identifies the running release: a new deploy gets a new value. Vercel's deployment id when it is
 * there, else the time of the build (stamped in next.config.ts), else "local" (tests, scripts).
 */
export const codeVersion = (): string => process.env.VERCEL_DEPLOYMENT_ID?.trim() || process.env.LEOPAD_BUILD || "local";
