import "server-only";
import { currentUser, type User } from "./auth";

/**
 * Refuses state-changing requests from other sites. Browsers send Sec-Fetch-Site on every
 * request; when it is missing, an Origin header must be present.
 */
export function crossSiteRejection(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  if (site) {
    return site === "same-origin" || site === "none" ? null : error(403, "Cross-site request refused.");
  }
  const origin = request.headers.get("origin");
  return origin && origin !== "null" ? null : error(403, "Cross-site request refused.");
}

export function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

export async function readJson(request: Request, maxBytes = 64 * 1024): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  if (text.length > maxBytes) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Runs the CSRF check and loads the signed-in user for an API route. */
export async function guard(request: Request): Promise<{ user: User } | { response: Response }> {
  const rejected = crossSiteRejection(request);
  if (rejected) return { response: rejected };
  const user = await currentUser();
  if (!user) return { response: error(401, "Sign in first.") };
  return { user };
}
