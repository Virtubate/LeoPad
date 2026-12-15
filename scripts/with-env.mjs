// Runs a command with the variables from an env file, which win over whatever the shell already
// has set. `node --env-file` and Next.js both let the shell win, so a shell that still carries the
// production DATABASE_URL would silently send a dev server or a script to production.
//   node scripts/with-env.mjs .env.local next dev
//   node scripts/with-env.mjs .env.prod node scripts/pause.mjs on
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const [file, command, ...args] = process.argv.slice(2);
if (!file || !command) {
  console.error("Usage: node scripts/with-env.mjs <env file> <command> [args...]");
  process.exit(1);
}
// Without the file (a fresh checkout), nothing remote may leak in from the shell either.
const fromFile = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : { DATABASE_URL: "", DATABASE_URL_UNPOOLED: "" };
const run = spawnSync(command, args, {
  stdio: "inherit",
  env: { ...process.env, ...fromFile, PATH: `node_modules/.bin:${process.env.PATH ?? ""}` },
});
process.exit(run.status ?? 1);
