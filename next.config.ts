import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  serverExternalPackages: ["@electric-sql/pglite", "playwright-core", "imapflow", "mailparser", "pdf-lib", "@pdf-lib/fontkit", "nodemailer"],
  // playwright-core reads browsers.json at load time, and the resume fonts are read from disk;
  // file tracing picks up neither.
  outputFileTracingIncludes: {
    "/**": ["./node_modules/playwright-core/**/*", "./assets/fonts/*.ttf"],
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
