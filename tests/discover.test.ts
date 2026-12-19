import { beforeEach, describe, expect, it, vi } from "vitest";

/** The hourly discovery run: how it shares its time. Everything it calls is faked. */
const fake = vi.hoisted(() => ({
  users: [] as string[],
  /** Whether each person's queue is short of a day of applications. */
  short: {} as Record<string, boolean>,
  /** How many review batches each person still has jobs for. */
  left: {} as Record<string, number>,
  calls: [] as string[],
  boards: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/core/access", () => ({ accountOpen: () => "true" }));
vi.mock("@/lib/core/db", () => ({ sql: async () => fake.users.map((user_id) => ({ user_id })) }));
vi.mock("@/lib/profile/store", () => ({ getProfile: async () => ({ profile: {} }) }));
vi.mock("@/lib/profile/profile", () => ({ isProfileReady: () => true }));
vi.mock("@/lib/jobs/refresh", () => ({
  jobsStatus: async () => ({ activeJobs: 1 }),
  refreshBatch: async () => {
    fake.boards -= 10;
    return { busy: false, refreshed: 10, remaining: Math.max(0, fake.boards) };
  },
}));
vi.mock("@/lib/matching/matches", () => ({
  matchesAreStale: async () => true,
  computeMatches: async (userId: string) => void fake.calls.push(`rank ${userId}`),
}));
vi.mock("@/lib/matching/fits", () => ({
  reviewNextBatch: async (userId: string) => {
    fake.calls.push(`review ${userId}`);
    const reviewed = fake.left[userId] > 0 ? 4 : 0;
    fake.left[userId]--;
    return { reviewed, short: fake.short[userId] };
  },
}));

describe("discover", () => {
  beforeEach(() => {
    Object.assign(fake, { users: ["ada", "bo"], short: { ada: true, bo: false }, left: { ada: 3, bo: 5 }, calls: [], boards: 20 });
  });

  it("ranks everyone first, then takes turns reviewing, with more turns for someone short of good fits", async () => {
    const { discover } = await import("@/lib/agent/pipeline");
    const result = await discover(60_000);
    // Bo isn't short, so one batch. Ada is, so she carries on until her jobs run out.
    expect(fake.calls).toEqual(["rank ada", "rank bo", "review ada", "review bo", "review ada", "review ada", "review ada"]);
    expect(result).toMatchObject({ boardsRefreshed: 20, usersRanked: 2, fitsReviewed: 16 });
  });

  it("reads a limited number of boards in one run", async () => {
    fake.boards = 5000;
    const { discover } = await import("@/lib/agent/pipeline");
    expect((await discover(60_000)).boardsRefreshed).toBe(300);
  });
});
