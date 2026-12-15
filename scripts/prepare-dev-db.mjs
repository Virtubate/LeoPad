// Makes a fresh copy of the production database safe to develop on: marks it as 'dev' (so a dev
// server will use it), turns auto-apply off for the copied users and signs them out. Run it once
// after creating the dev branch, and again after resetting it from production.
//   node scripts/with-env.mjs .env.local node scripts/prepare-dev-db.mjs
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import pg from "pg";

const host = (url) => {
  try {
    return new URL(url ?? "").host;
  } catch {
    return "";
  }
};
const here = host(process.env.DATABASE_URL);
const production = existsSync(".env.prod") ? host(parseEnv(readFileSync(".env.prod", "utf8")).DATABASE_URL) : "";
if (!here || !production || here === production || (process.env.NEON_BRANCH ?? "production") === "production") {
  console.error("Refused: this needs .env.prod to compare against, and a DATABASE_URL on another Neon branch than production.");
  process.exit(1);
}
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query("begin");
  await client.query("update environment set name = 'dev'");
  const off = await client.query("update apply_settings set enabled = false where enabled");
  const out = await client.query("delete from sessions");
  await client.query("commit");
  console.log(`Marked ${process.env.NEON_BRANCH} as a dev database; auto-apply off for ${off.rowCount} copied user(s), ${out.rowCount} session(s) cleared.`);
} catch (error) {
  await client.query("rollback");
  throw error;
} finally {
  await client.end();
}
