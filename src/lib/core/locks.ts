import "server-only";
import { sql } from "./db";

/** A named lock that expires on its own, so a crashed holder can't keep it forever. */
export async function acquireLock(name: string, seconds: number): Promise<boolean> {
  const rows = await sql(
    `insert into locks (name, locked_until) values ($1, now() + make_interval(secs => $2))
     on conflict (name) do update set locked_until = excluded.locked_until
       where locks.locked_until < now()
     returning name`,
    [name, seconds],
  );
  return rows.length > 0;
}

export async function releaseLock(name: string): Promise<void> {
  // In the past, so an acquire in the same clock tick (PGlite's clock is coarse) succeeds.
  await sql("update locks set locked_until = now() - interval '1 second' where name = $1", [name]);
}
