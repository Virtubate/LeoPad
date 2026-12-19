import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "@/lib/core/types";

/** Refreshing a company's board, against the in-memory database. Only the board's feed is faked. */
const fake = vi.hoisted(() => ({ feed: (): unknown => [] }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/jobs/boards", () => ({ BOARDS: [{ source: "greenhouse", slug: "acme", name: "Acme" }] }));
vi.mock("@/lib/jobs/sources", () => ({ fetchBoard: async () => fake.feed() }));

function job(id: string, description = "Write SQL."): Job {
  return {
    key: `greenhouse:acme:${id}`, source: "greenhouse", board: "acme", company: "Acme", externalId: id, title: `Analyst ${id}`,
    url: "", applyUrl: "", location: "San Diego, CA", description, remote: false, department: "", postedAt: new Date("2026-12-01T00:00:00Z"), compensation: "",
  };
}

describe("refreshBatch", () => {
  let db: typeof import("@/lib/core/db");
  let refresh: typeof import("@/lib/jobs/refresh");
  const saved = async () =>
    Object.fromEntries(
      (await db.sql<{ external_id: string; description: string; active: boolean }>("select external_id, description, active from jobs where board = 'acme'")).map((j) => [j.external_id, j.active ? j.description : "closed"]),
    );
  /** Makes the board due again and refreshes it. */
  async function run(feed: () => unknown) {
    fake.feed = feed;
    await db.sql("update boards set last_fetched_at = null");
    return refresh.refreshBatch();
  }

  beforeAll(async () => {
    db = await import("@/lib/core/db");
    refresh = await import("@/lib/jobs/refresh");
  }, 60_000);
  beforeEach(async () => {
    await refresh.jobsStatus();
    await run(() => [job("1"), job("2")]);
  });

  it("saves a board's jobs and closes the ones that left it", async () => {
    expect(await saved()).toEqual({ "1": "Write SQL.", "2": "Write SQL." });
    const status = await run(() => [job("2"), job("3")]);
    expect(status).toMatchObject({ refreshed: 1, remaining: 0, activeJobs: 2 });
    expect(await saved()).toEqual({ "1": "closed", "2": "Write SQL.", "3": "Write SQL." });
  });

  it("writes only the postings that changed", async () => {
    // A mark the feed doesn't have: it survives as long as the row isn't written again.
    await db.sql("update jobs set description = 'untouched' where board = 'acme' and external_id in ('1', '2')");
    await run(() => [job("1"), job("2", "Write SQL and build dashboards.")]);
    expect(await saved()).toMatchObject({ "1": "untouched", "2": "Write SQL and build dashboards." });
  });

  it("opens a job again when it comes back", async () => {
    await run(() => [job("2")]);
    expect((await saved())["1"]).toBe("closed");
    await run(() => [job("1"), job("2")]);
    expect((await saved())["1"]).toBe("Write SQL.");
  });

  it("carries a board with more new postings than fit in the time over to the next batch", async () => {
    const many = Array.from({ length: 250 }, (_, i) => job(`big${i}`));
    const open = async () => Object.values(await saved()).filter((d) => d !== "closed").length;
    // No time at all: each batch still writes one chunk, and the board stays due until it is read in full.
    fake.feed = () => many;
    await db.sql("update boards set last_fetched_at = null");
    expect(await refresh.refreshBatch(0)).toMatchObject({ refreshed: 0, remaining: 1 });
    expect(await open()).toBe(102);
    expect(await refresh.refreshBatch(0)).toMatchObject({ refreshed: 0, remaining: 1 });
    expect(await refresh.refreshBatch(0)).toMatchObject({ refreshed: 1, remaining: 0 });
    expect(await open()).toBe(250);
  });

  it("keeps a board's jobs open when its feed can't be read", async () => {
    await run(() => {
      throw new Error("The board's server kept answering that it was busy.");
    });
    expect(await saved()).toMatchObject({ "1": "Write SQL.", "2": "Write SQL." });
    const [board] = await db.sql<{ last_error: string | null; soon: boolean }>(
      "select last_error, last_fetched_at < now() - interval '10 hours' and last_fetched_at > now() - interval '12 hours' as soon from boards where slug = 'acme'",
    );
    expect(board.last_error).toContain("busy");
    // Not due this minute, but within the hour rather than after a full round.
    expect(board.soon).toBe(true);
  });
});
