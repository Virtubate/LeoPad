import "server-only";
import { BOARDS } from "./data/boards";
import { sql } from "./db";
import { fetchBoard, type SourceName } from "./sources";
import type { Job } from "./types";

const STALE_HOURS = 6;
const BOARDS_PER_BATCH = 10;
const LOCK_SECONDS = 90;
const UPSERT_CHUNK = 200;

async function acquireLock(name: string, seconds: number): Promise<boolean> {
  const rows = await sql(
    `insert into locks (name, locked_until) values ($1, now() + make_interval(secs => $2))
     on conflict (name) do update set locked_until = excluded.locked_until
       where locks.locked_until < now()
     returning name`,
    [name, seconds],
  );
  return rows.length > 0;
}

async function releaseLock(name: string): Promise<void> {
  await sql("update locks set locked_until = now() where name = $1", [name]);
}

async function syncBoards(): Promise<void> {
  await sql(
    `insert into boards (source, slug, name)
     select * from unnest($1::text[], $2::text[], $3::text[])
     on conflict (source, slug) do update set name = excluded.name`,
    [BOARDS.map((b) => b.source), BOARDS.map((b) => b.slug), BOARDS.map((b) => b.name)],
  );
}

async function saveJobs(jobs: Job[]): Promise<void> {
  for (let i = 0; i < jobs.length; i += UPSERT_CHUNK) {
    const chunk = jobs.slice(i, i + UPSERT_CHUNK);
    const col = <K extends keyof Job>(k: K) => chunk.map((j) => j[k]);
    await sql(
      `insert into jobs (key, source, board, company, external_id, title, url, apply_url, location,
                         description, remote, department, posted_at, compensation)
       select * from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
                            $8::text[], $9::text[], $10::text[], $11::boolean[], $12::text[],
                            $13::timestamptz[], $14::text[])
       on conflict (key) do update set
         company = excluded.company, title = excluded.title, url = excluded.url,
         apply_url = excluded.apply_url, location = excluded.location, description = excluded.description,
         remote = excluded.remote, department = excluded.department, posted_at = excluded.posted_at,
         compensation = excluded.compensation, active = true, last_seen_at = now()`,
      [
        col("key"), col("source"), col("board"), col("company"), col("externalId"), col("title"), col("url"),
        col("applyUrl"), col("location"), col("description"), col("remote"), col("department"),
        chunk.map((j) => (j.postedAt ? j.postedAt.toISOString() : null)), col("compensation"),
      ],
    );
  }
}

async function refreshBoard(source: SourceName, slug: string, name: string): Promise<void> {
  try {
    const jobs = await fetchBoard(source, slug, name);
    await saveJobs(jobs);
    // Jobs missing from the board have closed.
    await sql(
      "update jobs set active = false where source = $1 and board = $2 and active and not (key = any($3::text[]))",
      [source, slug, jobs.map((j) => j.key)],
    );
    await sql(
      "update boards set last_fetched_at = now(), last_error = null, job_count = $3 where source = $1 and slug = $2",
      [source, slug, jobs.length],
    );
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : "fetch failed";
    await sql("update boards set last_fetched_at = now(), last_error = $3 where source = $1 and slug = $2", [
      source,
      slug,
      message,
    ]);
  }
}

export interface RefreshStatus {
  busy: boolean;
  refreshed: number;
  remaining: number;
  totalBoards: number;
  lastRefreshAt: string | null;
  activeJobs: number;
}

export async function jobsStatus(): Promise<Omit<RefreshStatus, "busy" | "refreshed">> {
  await syncBoards();
  const [row] = await sql<{ remaining: number; total: number; last: Date | null; active: number }>(
    `select
       (select count(*)::int from boards where last_fetched_at is null
          or last_fetched_at < now() - make_interval(hours => $1)) as remaining,
       (select count(*)::int from boards) as total,
       (select max(last_fetched_at) from boards) as last,
       (select count(*)::int from jobs where active) as active`,
    [STALE_HOURS],
  );
  return {
    remaining: row.remaining,
    totalBoards: row.total,
    lastRefreshAt: row.last ? new Date(row.last).toISOString() : null,
    activeJobs: row.active,
  };
}

/** Refreshes the stalest few boards. Callers repeat until `remaining` is 0. */
export async function refreshBatch(): Promise<RefreshStatus> {
  if (!(await acquireLock("refresh", LOCK_SECONDS))) {
    return { busy: true, refreshed: 0, ...(await jobsStatus()) };
  }
  try {
    await syncBoards();
    const stale = await sql<{ source: SourceName; slug: string; name: string }>(
      `select source, slug, name from boards
       where last_fetched_at is null or last_fetched_at < now() - make_interval(hours => $1)
       order by last_fetched_at nulls first limit $2`,
      [STALE_HOURS, BOARDS_PER_BATCH],
    );
    await Promise.all(stale.map((b) => refreshBoard(b.source, b.slug, b.name)));
    return { busy: false, refreshed: stale.length, ...(await jobsStatus()) };
  } finally {
    await releaseLock("refresh");
  }
}
