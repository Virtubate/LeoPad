import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Tests never reach a real database or act as the live deployment, whatever the shell has set.
  test: { include: ["tests/**/*.test.ts"], env: { DATABASE_URL: "", DATABASE_URL_UNPOOLED: "", LEOPAD_LIVE: "" } },
});
