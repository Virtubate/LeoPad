import { describe, expect, it } from "vitest";
import { isUsLocation, rankJobs, requiredYears, scoreJob, titleScore } from "@/lib/matching/match";
import { salaryRange } from "@/lib/jobs/salary";
import { sponsorshipSignal } from "@/lib/jobs/sponsorship";
import { containsTerm, normalize } from "@/lib/core/text";
import type { Job, SearchProfile } from "@/lib/core/types";

const NOW = new Date("2026-12-09T00:00:00Z");

function profile(overrides: Partial<SearchProfile> = {}): SearchProfile {
  return {
    fullName: "Test",
    yearsExperience: 4.5,
    targetTitles: ["Business Systems Analyst", "Internal Tools Analyst", "Product Analyst"],
    coreSkills: ["SQL", "requirements", "dashboards", "workflows", "ERP"],
    secondarySkills: ["Jira", "Snowflake"],
    excludeTitleTerms: ["engineer", "intern"],
    needsSponsorship: true,
    usOnly: true,
    preferredLocations: [],
    remoteOk: true,
    maxPostedDays: 30,
    minScore: 40,
    salaryMin: 0,
    salaryMax: 0,
    ...overrides,
  };
}

function job(overrides: Partial<Job> = {}): Job {
  const id = overrides.externalId ?? overrides.title ?? "1";
  return {
    key: `ashby:acme:${id}`,
    source: "ashby",
    board: "acme",
    company: "Acme",
    externalId: id,
    title: "Business Systems Analyst",
    url: "https://example.com",
    applyUrl: "https://example.com/apply",
    location: "San Francisco, CA",
    description: "Gather requirements, write SQL, build dashboards and workflows in the ERP.",
    remote: false,
    department: "",
    postedAt: new Date(NOW.getTime() - 3 * 86_400_000),
    compensation: "",
    ...overrides,
  };
}

describe("titleScore", () => {
  it("prefers close titles", () => {
    const targets = ["Internal Tools Analyst", "Business Systems Analyst"];
    expect(titleScore("Internal Tools & Data Product Analyst", targets)).toBeGreaterThan(0.8);
    expect(titleScore("Senior Business Systems Analyst", targets)).toBe(1);
    expect(titleScore("Account Executive", targets)).toBe(0);
  });
});

describe("isUsLocation", () => {
  it.each([
    ["San Francisco, CA", true],
    ["Remote - US: Select locations", true],
    ["US-CA-Menlo Park", true],
    ["SEA, SF, NYC, CHI", true],
    ["Chicago, IL; Atlanta, GA; Toronto, Canada", true],
    ["San Jose, CR", false],
    ["London", false],
    ["Remote", null],
    ["", null],
  ])("%s -> %s", (location, expected) => {
    expect(isUsLocation(location)).toBe(expected);
  });
});

describe("requiredYears", () => {
  it("reads the smallest experience requirement", () => {
    expect(requiredYears("You have 7+ years of experience in analytics")).toBe(7);
    expect(requiredYears("3-5 years experience; 10 years of history at the company")).toBe(3);
    expect(requiredYears("We were founded 12 years ago")).toBeNull();
  });
});

describe("containsTerm", () => {
  it("handles plurals and word boundaries", () => {
    const text = normalize("Identify where an AI agent could help; SQL-heavy role");
    expect(containsTerm(text, "AI agents")).toBe(true);
    expect(containsTerm(text, "SQL")).toBe(true);
    expect(containsTerm(normalize("NoSQL databases"), "SQL")).toBe(false);
  });
});

describe("sponsorshipSignal", () => {
  it.each([
    ["Please note that this position is not eligible for visa sponsorship.", "no"],
    ["We are unable to sponsor visas for this role.", "no"],
    ["Candidates must be authorized to work without sponsorship.", "no"],
    ["Visa sponsorship is available for this position.", "yes"],
    ["Great benefits and snacks.", "unknown"],
  ])("%s", (text, expected) => {
    expect(sponsorshipSignal(text)).toBe(expected);
  });
});

describe("scoreJob", () => {
  it("penalizes senior titles, stale postings and big experience gaps", () => {
    const p = profile();
    const base = scoreJob(job(), p, NOW).score;
    const senior = scoreJob(job({ title: "Principal Business Systems Analyst" }), p, NOW);
    const stale = scoreJob(job({ postedAt: new Date(NOW.getTime() - 200 * 86_400_000) }), p, NOW);
    const years = scoreJob(job({ description: "SQL requirements dashboards. 10+ years of experience." }), p, NOW);
    expect(senior.score).toBeLessThan(base);
    expect(senior.notes).toContain("title is above your level");
    expect(stale.score).toBeLessThan(base);
    expect(stale.notes.some((n) => n.includes("days ago"))).toBe(true);
    expect(years.notes).toContain("asks for 10+ years");
  });
});

describe("rankJobs", () => {
  it("filters, scores and merges one role posted in several cities", () => {
    const jobs = [
      job({ externalId: "1", location: "New York, NY" }),
      job({ externalId: "2", location: "Seattle, WA" }),
      job({ externalId: "3", title: "Software Engineer" }),
      job({ externalId: "4", location: "London" }),
      job({ externalId: "5", title: "Product Analyst", description: "SQL. We cannot sponsor visas." }),
      job({ externalId: "6", title: "Office Coordinator", description: "Order snacks." }),
    ];
    const { matches, filtered } = rankJobs(jobs, profile(), NOW);
    expect(matches).toHaveLength(1);
    expect(matches[0].locations).toEqual(["New York, NY", "Seattle, WA"]);
    expect(matches[0].postingCount).toBe(2);
    expect(filtered.map((f) => f.reason.split(" (")[0]).sort()).toEqual([
      "location outside the US",
      "posting says no visa sponsorship",
      "score 15 below 40",
      'title contains "engineer"',
    ]);
  });
});

describe("sponsorship wording", () => {
  it("reads Verkada-style sponsorship statements", async () => {
    const { sponsorshipSignal } = await import("@/lib/jobs/sponsorship");
    expect(sponsorshipSignal("We do sponsor and take over sponsorship of employment visas for this role.")).toBe("yes");
    expect(sponsorshipSignal("We do not sponsor visas for this role.")).toBe("no");
  });
});

describe("salary", () => {
  it("reads yearly and hourly ranges from postings", () => {
    expect(salaryRange("", "The base pay range is $150,000 - $200,000 USD.")).toEqual({ min: 150_000, max: 200_000 });
    expect(salaryRange("$150K – $200K")).toEqual({ min: 150_000, max: 200_000 });
    expect(salaryRange("Pay: $60 to $75 per hour")).toEqual({ min: 124_800, max: 156_000 });
    expect(salaryRange("We raised $20 - $30 million")).toBeNull();
    expect(salaryRange("No pay listed")).toBeNull();
  });

  it("drops jobs paying below the minimum and keeps jobs without stated pay", () => {
    const low = job({ externalId: "low", description: `${job().description} Salary $70,000 - $90,000.` });
    const high = job({ externalId: "high", title: "Product Analyst", description: `${job().description} Salary $150,000 - $190,000.` });
    const none = job({ externalId: "none", title: "Internal Tools Analyst" });
    const { matches, filtered } = rankJobs([low, high, none], profile({ salaryMin: 120_000, salaryMax: 180_000 }), NOW);
    expect(filtered.map((f) => f.reason)).toContain("pays up to $90K, below your $120K minimum");
    expect(matches.map((m) => m.job.externalId).sort()).toEqual(["high", "none"]);
    const h = matches.find((m) => m.job.externalId === "high")!;
    expect(h.notes).toContain("pays $150K–$190K");
    expect(h.notes).toContain("reaches your target pay");
  });
});
