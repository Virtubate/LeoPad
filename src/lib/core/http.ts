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

/**
 * Reads the body, stopping as soon as it passes maxBytes, so an oversized or chunked
 * upload never sits in memory in full. Returns null when it is too large.
 */
export async function readBody(request: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function readJson(request: Request, maxBytes = 64 * 1024): Promise<Record<string, unknown> | null> {
  const bytes = await readBody(request, maxBytes);
  if (!bytes) return null;
  const text = new TextDecoder().decode(bytes);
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

/** `guard` for the admin's routes: anyone else gets the same answer as for a page that doesn't exist. */
export async function guardAdmin(request: Request): Promise<{ user: User } | { response: Response }> {
  const auth = await guard(request);
  if ("response" in auth) return auth;
  return auth.user.admin ? auth : { response: error(404, "Not found.") };
}
