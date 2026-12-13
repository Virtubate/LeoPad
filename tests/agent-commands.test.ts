import { describe, expect, it } from "vitest";
import { buildAskMessages, parseAgentPlan } from "@/lib/agent-commands";

describe("parseAgentPlan", () => {
  it("keeps known actions and clamps their values", () => {
    const until = new Date(Date.now() + 3_600_000).toISOString();
    const plan = parseAgentPlan(JSON.stringify({
      reply: "Done.",
      actions: [
        { type: "set_daily_limit", limit: 8 },
        { type: "send_now", count: 9 },
        { type: "pause", until },
        { type: "skip_company", company: " Coinbase " },
        { type: "add_titles", titles: ["Product Analyst", ""] },
      ],
    }));
    expect(plan).toEqual({
      reply: "Done.",
      actions: [
        { type: "set_daily_limit", limit: 8 },
        { type: "send_now", count: 3 },
        { type: "pause", until },
        { type: "skip_company", company: "Coinbase" },
        { type: "add_titles", titles: ["Product Analyst"] },
      ],
    });
  });

  it("drops unknown, out of range and past actions", () => {
    const plan = parseAgentPlan(JSON.stringify({
      reply: "Hmm.",
      actions: [
        { type: "delete_account" },
        { type: "set_daily_limit", limit: 500 },
        { type: "pause", until: "2020-01-01T00:00:00Z" },
        { type: "pause", until: new Date(Date.now() + 30 * 86_400_000).toISOString() },
        { type: "set_min_fit", minFit: "any" },
        { type: "set_auto_apply", enabled: "yes" },
      ],
    }));
    expect(plan).toEqual({ reply: "Hmm.", actions: [] });
  });

  it("returns null for replies without JSON or content", () => {
    expect(parseAgentPlan("sure")).toBeNull();
    expect(parseAgentPlan("{}")).toBeNull();
  });
});

describe("buildAskMessages", () => {
  it("includes the status and the message", () => {
    const [system, user] = buildAskMessages("pause for today", {
      localTime: "Sun Dec 13 2026 11:00 GMT-0800", enabled: true, pausedUntil: null, dailyLimit: 10, minFit: "good",
      sentToday: 3, questionsWaiting: 0, upNext: ["Analyst at Stripe"], recent: [], targetTitles: ["Analyst"],
      skipTerms: [], locations: [], salaryMin: 0,
    });
    expect(system.content).toContain("set_daily_limit");
    expect(user.content).toContain("Analyst at Stripe");
    expect(user.content).toContain("pause for today");
  });
});
