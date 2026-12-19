import "server-only";
import { createHash } from "node:crypto";
import { BOARDS } from "./boards";
import { sql } from "@/lib/core/db";
import { acquireLock, releaseLock } from "@/lib/core/locks";
import { fetchBoard, type SourceName } from "./sources";
import type { Job } from "@/lib/core/types";

/** How old a board's jobs may get before it is read again. Twelve hours keeps a full round of every board to two a day. */
const STALE_HOURS = 12;
const BOARDS_PER_BATCH = 10;
const LOCK_SECONDS = 90;
const UPSERT_CHUNK = 100;
/** How long one batch may keep writing. A board with more new postings than fit carries on in the next batch. */
const BATCH_MS = 40_000;


let synced: Promise<unknown> | null = null;

/** Puts the list of boards in the database: once per running copy of the app, writing only rows that are new or renamed. */
function syncBoards(): Promise<unknown> {
  synced ??= sql(
    `insert into boards (source, slug, name)
     select * from unnest($1::text[], $2::text[], $3::text[])
     on conflict (source, slug) do update set name = excluded.name where boards.name is distinct from excluded.name`,
    [BOARDS.map((b) => b.source), BOARDS.map((b) => b.slug), BOARDS.map((b) => b.name)],
  ).catch((e) => {
    synced = null;
    throw e;
  });
  return synced;
}

/** A fingerprint of everything LeoPad stores about a posting, to tell whether the board changed it. */
export function contentHash(j: Job): string {
  const parts = [j.company, j.title, j.url, j.applyUrl, j.location, j.description, j.remote, j.department, j.postedAt?.toISOString() ?? null, j.compensation];
  return createHash("sha1").update(JSON.stringify(parts)).digest("hex");
}

/**
 * Writes postings a chunk at a time until `until` (epoch ms). False when time ran out first: what
 * was written stays, so the next try has less left to do. At least one chunk is always written.
 */
async function saveJobs(jobs: Job[], until: number): Promise<boolean> {
  for (let i = 0; i < jobs.length; i += UPSERT_CHUNK) {
    if (i > 0 && Date.now() > until) return false;
    const chunk = jobs.slice(i, i + UPSERT_CHUNK);
    const col = <K extends keyof Job>(k: K) => chunk.map((j) => j[k]);
    await sql(
      `insert into jobs (key, source, board, company, external_id, title, url, apply_url, location,
                         description, remote, department, posted_at, compensation, content_hash)
       select * from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
                            $8::text[], $9::text[], $10::text[], $11::boolean[], $12::text[],
                            $13::timestamptz[], $14::text[], $15::text[])
       on conflict (key) do update set
         company = excluded.company, title = excluded.title, url = excluded.url,
         apply_url = excluded.apply_url, location = excluded.location, description = excluded.description,
         remote = excluded.remote, department = excluded.department, posted_at = excluded.posted_at,
         compensation = excluded.compensation, content_hash = excluded.content_hash, active = true, last_seen_at = now()`,
      [
        col("key"), col("source"), col("board"), col("company"), col("externalId"), col("title"), col("url"),
        col("applyUrl"), col("location"), col("description"), col("remote"), col("department"),
        chunk.map((j) => (j.postedAt ? j.postedAt.toISOString() : null)), col("compensation"), chunk.map(contentHash),
      ],
    );
  }
  return true;
}

/** Reads one board. False when its new postings didn't all fit in the time: it stays due and carries on next batch. */
async function refreshBoard(source: SourceName, slug: string, name: string, until: number): Promise<boolean> {
  try {
    const jobs = await fetchBoard(source, slug, name);
    // Most postings are the same as last time. Only the new, changed and reopened ones are written,
    // which is what lets many boards be refreshed in one run.
    const saved = await sql<{ key: string; content_hash: string | null }>(
      "select key, content_hash from jobs where source = $1 and board = $2 and active",
      [source, slug],
    );
    const known = new Map(saved.map((s) => [s.key, s.content_hash]));
    if (!(await saveJobs(jobs.filter((j) => known.get(j.key) !== contentHash(j)), until))) return false;
    // Jobs missing from the board have closed.
    await sql(
      "update jobs set active = false where source = $1 and board = $2 and active and not (key = any($3::text[]))",
      [source, slug, jobs.map((j) => j.key)],
    );
    await sql(
      "update boards set last_fetched_at = now(), last_error = null, job_count = $3 where source = $1 and slug = $2",
      [source, slug, jobs.length],
    );
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : "fetch failed";
    // Due again in an hour, not a full round later: most failures are a busy server.
    await sql(
      "update boards set last_fetched_at = now() - make_interval(hours => $4), last_error = $3 where source = $1 and slug = $2",
      [source, slug, message, STALE_HOURS - 1],
    );
    return true;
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

/**
 * Refreshes the few boards that have waited longest, for about `budgetMs`. Callers repeat until
 * `remaining` is 0. `refreshed` counts the boards read in full. A board never read counts as one
 * that just came due, so a long list of new boards doesn't hold up the ones already being watched.
 */
export async function refreshBatch(budgetMs: number = BATCH_MS): Promise<RefreshStatus> {
  if (!(await acquireLock("refresh", LOCK_SECONDS))) {
    return { busy: true, refreshed: 0, ...(await jobsStatus()) };
  }
  try {
    await syncBoards();
    const stale = await sql<{ source: SourceName; slug: string; name: string }>(
      `select source, slug, name from boards
       where last_fetched_at is null or last_fetched_at < now() - make_interval(hours => $1)
       order by coalesce(last_fetched_at, now() - make_interval(hours => $1)), source, slug limit $2`,
      [STALE_HOURS, BOARDS_PER_BATCH],
    );
    const until = Date.now() + budgetMs;
    const finished = await Promise.all(stale.map((b) => refreshBoard(b.source, b.slug, b.name, until)));
    return { busy: false, refreshed: finished.filter(Boolean).length, ...(await jobsStatus()) };
  } finally {
    await releaseLock("refresh");
  }
}
