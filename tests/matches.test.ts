import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { SearchProfile } from "@/lib/core/types";

/** How a person's list of matches is kept up to date, against the in-memory database. */
vi.mock("server-only", () => ({}));

const PROFILE: SearchProfile = {
  fullName: "Ada Byron",
  yearsExperience: 4.5,
  targetTitles: ["Business Systems Analyst"],
  coreSkills: ["SQL", "requirements", "dashboards", "workflows", "ERP"],
  secondarySkills: ["Jira"],
  excludeTitleTerms: ["engineer"],
  needsSponsorship: false,
  usOnly: true,
  preferredLocations: [],
  remoteOk: true,
  maxPostedDays: 30,
  minScore: 40,
  salaryMin: 0,
  salaryMax: 0,
};
const SKILLED = "Gather requirements, write SQL, build dashboards and workflows in the ERP.";

describe("computeMatches", () => {
  const userId = randomUUID();
  let db: typeof import("@/lib/core/db");
  let matches: typeof import("@/lib/matching/matches");

  /** Saves a job. `age` is how long ago it was first seen. */
  async function job(id: string, fields: { title?: string; company?: string; description?: string; age?: string } = {}) {
    await db.sql(
      `insert into jobs (key, source, board, company, external_id, title, url, apply_url, location, description, posted_at, first_seen_at)
       values ($1, 'greenhouse', 'acme', $2, $1, $3, '', '', 'San Diego, CA', $4, now() - interval '2 days', now() - $5::interval)`,
      [`greenhouse:acme:${id}`, fields.company ?? "Acme", fields.title ?? `Business Systems Analyst ${id}`, fields.description ?? SKILLED, fields.age ?? "0 minutes"],
    );
  }
  const stored = async () =>
    Object.fromEntries(
      (await db.sql<{ job_key: string; score: number }>("select job_key, score from matches where user_id = $1", [userId])).map((m) => [m.job_key.split(":")[2], m.score]),
    );

  beforeAll(async () => {
    db = await import("@/lib/core/db");
    matches = await import("@/lib/matching/matches");
    await db.sql("insert into users (id, email, password_hash) values ($1, 'ada.matches@example.test', 'x')", [userId]);
    await db.sql("insert into profiles (user_id, data, updated_at) values ($1, '{}', now() - interval '3 days')", [userId]);
    await job("old", { age: "2 days" });
    await job("weak", { age: "2 days", title: "Business Analyst, Systems", description: "Write SQL." });
    await job("closing", { age: "2 days" });
    await job("eng", { age: "2 days", title: "Software Engineer" });
  }, 60_000);

  it("stores every match the first time, whatever its rank", async () => {
    await matches.computeMatches(userId, PROFILE);
    const first = await stored();
    expect(Object.keys(first).sort()).toEqual(["closing", "old", "weak"]);
    expect(first.weak).toBeLessThan(first.old);
    expect((await matches.listMatches(userId)).map((m) => m.key.split(":")[2]).sort()).toEqual(["closing", "old", "weak"]);
  });

  it("afterwards scores only jobs it hasn't seen, and takes closed ones out", async () => {
    const before = await stored();
    await db.sql("update jobs set description = 'Nothing relevant.' where key = 'greenhouse:acme:old'");
    await db.sql("update jobs set active = false where key = 'greenhouse:acme:closing'");
    await job("fresh");
    await job("repost", { title: "Business Systems Analyst old" });
    await matches.computeMatches(userId, PROFILE);
    const after = await stored();
    // "old" keeps its score: it wasn't read again. "repost" is a second posting of "old", left for the rebuild to merge.
    expect(Object.keys(after).sort()).toEqual(["fresh", "old", "weak"]);
    expect(after.old).toBe(before.old);
  });

  it("rebuilds from every open job once a day, but only on the scheduled run", async () => {
    await db.sql("update match_runs set full_at = now() - interval '25 hours' where user_id = $1", [userId]);
    const before = await stored();
    await matches.computeMatches(userId, PROFILE);
    expect((await stored()).old).toBe(before.old);
    await matches.computeMatches(userId, PROFILE, { routine: true });
    const after = await stored();
    // The edited description is read now. Its other posting still has the skills, and stands for the role.
    expect(after.old).toBeUndefined();
    expect(after.repost).toBe(before.old);
    const [row] = await db.sql<{ posting_count: number }>("select posting_count from matches where user_id = $1 and job_key = 'greenhouse:acme:repost'", [userId]);
    expect(row.posting_count).toBe(2);
  });

  it("rebuilds straight away when the profile changed", async () => {
    await db.sql("update profiles set updated_at = now() + interval '1 second' where user_id = $1", [userId]);
    await matches.computeMatches(userId, { ...PROFILE, minScore: 99 });
    expect(await stored()).toEqual({});
  });
});
