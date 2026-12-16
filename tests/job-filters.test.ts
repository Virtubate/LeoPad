import { describe, expect, it } from "vitest";
import { similarSaved } from "@/lib/answers/rules";
import { activeFilterCount, topCompanies, jobLevel, jobWorkplace, NO_FILTERS, passesFilters, postedAgo, readFilters, readJobsView, DEFAULT_JOBS_VIEW, topPlaces } from "@/lib/jobs/filters";
import { companyDomain } from "@/lib/jobs/logos";
import { startsWord, suggest } from "@/lib/core/words";

const job = { title: "Product Analyst", company: "Acme", postedAt: "2026-12-10T12:00:00.000Z", locations: ["San Diego, CA"], remote: false, years: 3, pay: { min: 110000, max: 140000 }, sponsorship: "unknown" };

describe("suggest", () => {
  const places = ["New York", "San Francisco", "Kansas City", "South San Francisco", "San Diego", "Santa Monica"];

  it("narrows the options to the ones a typed word begins", () => {
    expect(suggest(places, "San")).toEqual(["San Francisco", "San Diego", "Santa Monica", "South San Francisco"]);
    expect(suggest(places, "san d")).toEqual(["San Diego"]);
    expect(suggest(places, "")).toEqual(places);
    expect(suggest(places, "", ["new york"], 2)).toEqual(["San Francisco", "Kansas City"]);
    expect(suggest(places, "san", ["San Diego"], 2)).toEqual(["San Francisco", "Santa Monica"]);
    expect(suggest(["C++ Developer"], "c++")).toEqual(["C++ Developer"]);
  });

  it("matches the Where filter by the start of a word", () => {
    expect(startsWord("Kansas City, MO", "san")).toBe(false);
    expect(startsWord("Remote | South San Francisco, CA", "san")).toBe(true);
    expect(passesFilters({ ...job, locations: ["Kansas City, MO"] }, { ...NO_FILTERS, where: ["San"] })).toBe(false);
    expect(passesFilters(job, { ...NO_FILTERS, where: ["San"] })).toBe(true);
    expect(passesFilters(job, { ...NO_FILTERS, where: ["CA"] })).toBe(true);
    expect(passesFilters({ ...job, locations: ["Chicago, IL"] }, { ...NO_FILTERS, where: ["CA"] })).toBe(false);
  });
});

describe("jobLevel", () => {
  it("reads seniority from the title", () => {
    expect(jobLevel("Product Analyst")).toBe("Mid level");
    expect(jobLevel("Senior Product Manager, AI")).toBe("Senior");
    expect(jobLevel("Product Manager")).toBe("Mid level");
    expect(jobLevel("Manager, Order Management")).toBe("Manager");
    expect(jobLevel("Staff Data Analyst")).toBe("Lead / Staff");
    expect(jobLevel("Associate Business Analyst")).toBe("Entry level");
    expect(jobLevel("Data Science Intern")).toBe("Intern");
  });
});

describe("jobWorkplace", () => {
  it("uses the remote flag and location text", () => {
    expect(jobWorkplace(["Remote - US"], false)).toBe("Remote");
    expect(jobWorkplace(["New York (Hybrid)"], false)).toBe("Hybrid");
    expect(jobWorkplace(["Austin, TX"], true)).toBe("Remote");
    expect(jobWorkplace(["Austin, TX"], false)).toBe("On-site");
  });
});

describe("passesFilters", () => {
  it("applies each filter and keeps jobs that don't state years or pay", () => {
    expect(passesFilters(job, NO_FILTERS)).toBe(true);
    expect(passesFilters(job, { ...NO_FILTERS, where: ["san diego"] })).toBe(true);
    expect(passesFilters(job, { ...NO_FILTERS, where: ["Seattle"] })).toBe(false);
    expect(passesFilters(job, { ...NO_FILTERS, maxYears: 2 })).toBe(false);
    expect(passesFilters({ ...job, years: null }, { ...NO_FILTERS, maxYears: 2 })).toBe(true);
    expect(passesFilters(job, { ...NO_FILTERS, minPay: 150000 })).toBe(false);
    expect(passesFilters({ ...job, pay: null }, { ...NO_FILTERS, minPay: 150000 })).toBe(true);
    expect(passesFilters({ ...job, years: null }, { ...NO_FILTERS, maxYears: 2, yearsStated: true })).toBe(false);
    expect(passesFilters({ ...job, pay: null }, { ...NO_FILTERS, minPay: 150000, payListed: true })).toBe(false);
    expect(passesFilters({ ...job, sponsorship: "no" }, { ...NO_FILTERS, sponsorsOnly: true })).toBe(false);
    expect(passesFilters({ ...job, sponsorship: "unknown" }, { ...NO_FILTERS, sponsorsOnly: true })).toBe(false);
    expect(passesFilters({ ...job, sponsorship: "likely" }, { ...NO_FILTERS, sponsorsOnly: true })).toBe(true);
    expect(passesFilters(job, { ...NO_FILTERS, workplaces: ["Remote"] })).toBe(false);
    expect(passesFilters(job, { ...NO_FILTERS, levels: ["Mid level"] })).toBe(true);
  });

  it("filters by title words, company, posting date and listed pay", () => {
    const now = new Date("2026-12-15T12:00:00.000Z").getTime();
    expect(passesFilters(job, { ...NO_FILTERS, titleWords: ["systems", "ANALYST"] })).toBe(true);
    expect(passesFilters(job, { ...NO_FILTERS, titleWords: ["engineer"] })).toBe(false);
    expect(passesFilters(job, { ...NO_FILTERS, hideTitleWords: ["product"] })).toBe(false);
    expect(passesFilters(job, { ...NO_FILTERS, hideTitleWords: ["senior"] })).toBe(true);
    expect(passesFilters(job, { ...NO_FILTERS, companies: ["acme"] })).toBe(true);
    expect(passesFilters(job, { ...NO_FILTERS, companies: ["Globex"] })).toBe(false);
    expect(passesFilters(job, { ...NO_FILTERS, hideCompanies: ["ACME"] })).toBe(false);
    // "Acme" isn't hidden by a longer name that contains it.
    expect(passesFilters(job, { ...NO_FILTERS, hideCompanies: ["Acme Labs"] })).toBe(true);
    expect(passesFilters(job, { ...NO_FILTERS, postedWithin: 7 }, now)).toBe(true);
    expect(passesFilters(job, { ...NO_FILTERS, postedWithin: 3 }, now)).toBe(false);
    expect(passesFilters({ ...job, postedAt: null }, { ...NO_FILTERS, postedWithin: 30 }, now)).toBe(false);
    // "Lists pay" works on its own, without a minimum.
    expect(passesFilters({ ...job, pay: null }, { ...NO_FILTERS, payListed: true })).toBe(false);
    expect(passesFilters(job, { ...NO_FILTERS, payListed: true })).toBe(true);
    expect(activeFilterCount(NO_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...NO_FILTERS, payListed: true, hideCompanies: ["Acme"], companies: ["Globex"], postedWithin: 7, titleWords: ["analyst"] })).toBe(4);
    expect(topCompanies([{ company: "B" }, { company: "A" }, { company: "B" }], 2)).toEqual(["B", "A"]);
    expect(readFilters({ postedWithin: 5, companies: ["Acme", 1], titleWords: ["x".repeat(100)] })).toEqual({ ...NO_FILTERS, companies: ["Acme"], titleWords: ["x".repeat(60)] });
  });
});

describe("topPlaces", () => {
  it("counts cities once per job", () => {
    expect(topPlaces([{ locations: ["San Francisco, CA", "San Francisco Office"] }, { locations: ["San Francisco, CA"] }, { locations: ["Austin, TX"] }])).toEqual(["San Francisco", "Austin"]);
    // What is left after "Remote" is taken out isn't offered with its dash.
    expect(topPlaces([{ locations: ["Remote - USA"] }, { locations: ["Remote - San Francisco"] }, { locations: ["USA"] }])).toEqual(["USA", "San Francisco"]);
  });
});

describe("similarSaved", () => {
  const saved = new Map([
    ["legally authorized to work in united states", "Yes"],
    ["have worked for [company] before", "No"],
  ]);
  it("reuses answers to nearly identical questions", () => {
    expect(similarSaved("authorized to work in united states", saved)).toBe("Yes");
  });
  it("doesn't match different or negated questions", () => {
    expect(similarSaved("have interviewed with [company] before", saved)).toBeNull();
    expect(similarSaved("not legally authorized to work in united states", saved)).toBeNull();
    expect(similarSaved("willing to relocate to united states", saved)).toBeNull();
  });
});

describe("companyDomain", () => {
  it("guesses name.com and knows the exceptions", () => {
    expect(companyDomain("Stripe")).toBe("stripe.com");
    expect(companyDomain("New Relic")).toBe("newrelic.com");
    expect(companyDomain("Scale AI")).toBe("scale.com");
    expect(companyDomain("Datadog")).toBe("datadoghq.com");
  });
});

describe("postedAgo", () => {
  const now = new Date("2026-12-13T20:00:00Z");
  it("says how long ago in days, weeks or months", () => {
    expect(postedAgo("2026-12-13T08:00:00Z", now)).toBe("Today");
    expect(postedAgo("2026-12-12T08:00:00Z", now)).toBe("Yesterday");
    expect(postedAgo("2026-12-08T20:00:00Z", now)).toBe("5 days ago");
    expect(postedAgo("2026-11-22T20:00:00Z", now)).toBe("3 weeks ago");
    expect(postedAgo("2026-08-01T20:00:00Z", now)).toBe("4 months ago");
    expect(postedAgo(null, now)).toBe("");
  });
});

describe("readFilters", () => {
  it("keeps valid saved filters and resets anything malformed", () => {
    expect(readFilters({ where: ["Austin", 3], levels: ["Senior", "Wizard"], minPay: 120000, sponsorsOnly: true })).toEqual({
      ...NO_FILTERS, where: ["Austin"], levels: ["Senior"], minPay: 120000, sponsorsOnly: true,
    });
    expect(readFilters("nonsense")).toEqual(NO_FILTERS);
  });
});

describe("readJobsView", () => {
  it("restores a saved view and falls back to the default for a damaged cookie", () => {
    const saved = JSON.stringify({ filters: { minPay: 150000, payListed: true }, fitFilter: "strong", sort: "newest", view: "saved", newOnly: true });
    expect(readJobsView(saved)).toEqual({ filters: { ...NO_FILTERS, minPay: 150000, payListed: true }, fitFilter: "strong", sort: "newest", view: "saved", newOnly: true });
    expect(readJobsView("{oops")).toEqual(DEFAULT_JOBS_VIEW);
    expect(readJobsView(JSON.stringify({ sort: "random" })).sort).toBe("fit");
  });
});
