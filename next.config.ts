import type { NextConfig } from "next";

// Sent with every response. Pages also get a Content-Security-Policy from src/proxy.ts.
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The resume preview frames a PDF from this site, so framing is limited to this site, not refused.
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Stamps each build, so the code can tell one release from the next (src/lib/core/version.ts).
  env: { LEOPAD_BUILD: new Date().toISOString() },
  allowedDevOrigins: ["127.0.0.1"],
  serverExternalPackages: ["@electric-sql/pglite", "playwright-core", "imapflow", "mailparser", "pdf-lib", "@pdf-lib/fontkit", "nodemailer"],
  // playwright-core reads browsers.json at load time, and the resume fonts are read from disk;
  // file tracing picks up neither.
  outputFileTracingIncludes: {
    "/**": ["./node_modules/playwright-core/**/*", "./assets/fonts/*.ttf"],
  },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  async redirects() {
    return [{ source: "/for-you", destination: "/activity", permanent: true }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
