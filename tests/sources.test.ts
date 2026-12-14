import { describe, expect, it } from "vitest";
import { parseAshby, parseGreenhouse, parseLever } from "@/lib/jobs/sources";

describe("parsers", () => {
  it("unescapes Greenhouse content", () => {
    const [job] = parseGreenhouse("acme", "Acme", {
      jobs: [{
        id: 1, title: " Business Systems Analyst ", absolute_url: "https://x/1", location: { name: "Remote - USA" },
        content: "&lt;p&gt;Own &amp;amp; ship SQL&lt;/p&gt;", departments: [{ name: "Finance" }],
        first_published: "2026-11-01T10:00:00-05:00",
      }],
    });
    expect(job.title).toBe("Business Systems Analyst");
    expect(job.description).toBe("Own & ship SQL");
    expect(job.department).toBe("Finance");
    expect(job.key).toBe("greenhouse:acme:1");
    expect(job.postedAt?.toISOString()).toBe("2026-11-01T15:00:00.000Z");
  });

  it("joins Lever sections and salary", () => {
    const [job] = parseLever("acme", "Acme", [{
      id: "abc", text: "Data Analyst", hostedUrl: "h", applyUrl: "a",
      categories: { location: "New York, NY", department: "Ops" }, descriptionPlain: "Intro.",
      lists: [{ text: "You will", content: "<li>Write SQL</li>" }], workplaceType: "remote",
      createdAt: 1764547200000, salaryRange: { min: 100000, max: 130000, currency: "USD" },
    }]);
    expect(job.description).toContain("Write SQL");
    expect(job.description).toContain("You will");
    expect(job.remote).toBe(true);
    expect(job.compensation).toBe("100000-130000 USD");
  });

  it("skips unlisted Ashby jobs and merges locations", () => {
    const jobs = parseAshby("lambda", "Lambda", {
      jobs: [
        {
          id: "1", title: "Product Analyst", jobUrl: "j", applyUrl: "a", location: "San Francisco",
          secondaryLocations: [{ location: "Remote" }], descriptionPlain: "SQL", isListed: true,
          compensation: { compensationTierSummary: "$120K - $150K" },
        },
        { id: "2", title: "Hidden", isListed: false },
      ],
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0].location).toBe("San Francisco; Remote");
    expect(jobs[0].compensation).toBe("$120K - $150K");
  });

  it("returns nothing for unexpected shapes", () => {
    expect(parseLever("x", "X", { error: "nope" })).toEqual([]);
    expect(parseGreenhouse("x", "X", null)).toEqual([]);
  });
});
