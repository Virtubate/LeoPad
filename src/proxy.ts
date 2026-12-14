import { NextResponse, type NextRequest } from "next/server";

/**
 * Gives every page a Content-Security-Policy: scripts run only from this site with a fresh
 * per-request nonce, nothing loads from elsewhere except company logos, pages can't be framed by
 * other sites, and forms post only here. Next.js reads the nonce from the request header and puts
 * it on its own scripts.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // React writes inline style attributes, which a nonce can't cover.
    "style-src 'self' 'unsafe-inline'",
    // Company logos come from Google's favicon service, which answers from gstatic.com.
    "img-src 'self' data: blob: https://www.google.com https://*.gstatic.com",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    "frame-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join("; ");

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: API responses are JSON, images and PDFs, and static files never change.
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
