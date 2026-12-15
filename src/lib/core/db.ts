import "server-only";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { isLive } from "./live";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
// On globalThis, not in module variables: dev servers load this module more than once
// and reload it on edits, and each copy must share one database.
const cache = globalThis as unknown as { dbPool?: pg.Pool; dbAllowed?: Promise<void>; dbLocal?: Promise<PGlite> };

export async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  if (databaseUrl !== "") {
    cache.dbPool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
    await (cache.dbAllowed ??= refuseProduction(cache.dbPool));
    return (await cache.dbPool.query(text, params)).rows as T[];
  }
  cache.dbLocal ??= startLocal().catch((error: unknown) => {
    cache.dbLocal = undefined;
    throw error;
  });
  return (await (await cache.dbLocal).query<T>(text, params)).rows;
}

/**
 * Only the live deployment may use the production database. Any other copy of the app (a dev
 * server, a test) that finds itself connected to it stops here, before reading or writing a row.
 * A database says what it is in `environment`; one that doesn't say counts as production.
 */
async function refuseProduction(pool: pg.Pool): Promise<void> {
  if (isLive()) return;
  const name = await pool.query<{ name: string }>("select name from environment").then(
    (result) => result.rows[0]?.name ?? "production",
    () => "production",
  );
  if (name === "production") {
    throw new Error(
      "This copy of LeoPad is not the live one, so it won't use the production database. " +
        "Start it with `npm run dev`, which uses the dev database in .env.local (see Environments in docs/architecture.md).",
    );
  }
}

async function startLocal(): Promise<PGlite> {
  // Two processes writing one PGlite folder corrupt it, and production builds run
  // several workers, so production builds and servers get a fresh in-memory database. So do tests.
  const db = new PGlite(process.env.NODE_ENV === "development" ? ".pglite" : undefined);
  try {
    await db.exec("create table if not exists schema_migrations (name text primary key)");
    const done = new Set(
      (await db.query<{ name: string }>("select name from schema_migrations")).rows.map((r) => r.name),
    );
    const files = (await readdir("migrations").catch(() => [])).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files.filter((f) => !done.has(f))) {
      const migration = await readFile(`migrations/${file}`, "utf8");
      await db.transaction(async (tx) => {
        await tx.exec(migration);
        await tx.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    return db;
  } catch (error) {
    // Close it so the next query's retry is the only PGlite open on the folder.
    await db.close().catch(() => undefined);
    throw error;
  }
}
