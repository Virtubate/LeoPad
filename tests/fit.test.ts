import { describe, expect, it } from "vitest";
import { buildFitMessages, buildScreenMessages, parseFitReview, parseScreen, requirementSentences, sampleFitReview, verdictFor } from "@/lib/matching/fit";

const JOB = {
  title: "Sr. Analyst Business Systems",
  company: "Verkada",
  description:
    "About the role. You will partner with Sales and GTM Operations. What You Bring: Bachelor's degree in Math, CS, Business, or another technical field. " +
    "3–5 years of relevant experience in business systems, revenue operations, or GTM product management. " +
    "Hands-on experience with Salesforce Sales Cloud administration and CPQ configuration. " +
    "Strong SQL skills and experience building reporting dashboards in Tableau.",
};

const RESUME =
  "Technical Product Analyst. Wrote SQL reporting for finance systems and built Tableau dashboards for executives. " +
  "Led ERP migrations and requirements for business systems used by operations teams.";

describe("parseFitReview", () => {
  it("reads a valid reply and makes the verdict follow the score", () => {
    const review = parseFitReview(
      "```json\n" +
        JSON.stringify({
          score: 72,
          verdict: "strong",
          summary: "You match the SQL and reporting work. You haven't administered Salesforce.",
          requirements: [
            { text: "SQL and Tableau", importance: "must", met: "yes", evidence: "Built Tableau dashboards" },
            { text: "Salesforce admin", importance: "must", met: "no", evidence: "Not in resume" },
            { text: "CPQ", importance: "nice", met: "maybe", evidence: "" },
          ],
          gaps: ["Show any CRM work"],
        }) +
        "\n```",
    );
    expect(review?.score).toBe(72);
    expect(review?.verdict).toBe("good");
    expect(review?.requirements.map((r) => r.met)).toEqual(["yes", "no", "no"]);
    expect(review?.requirements[2].importance).toBe("nice");
  });

  it("rejects replies without a score or requirements", () => {
    expect(parseFitReview("I think this is a good fit.")).toBeNull();
    expect(parseFitReview(JSON.stringify({ score: "high", summary: "x", requirements: [{ text: "a" }] }))).toBeNull();
    expect(parseFitReview(JSON.stringify({ score: 80, summary: "x", requirements: [] }))).toBeNull();
  });

  it("clamps out-of-range scores", () => {
    const review = parseFitReview(JSON.stringify({ score: 140, summary: "ok", requirements: [{ text: "SQL" }] }));
    expect(review?.score).toBe(100);
  });
});

describe("verdictFor", () => {
  it("uses the documented bands", () => {
    expect([90, 85, 84, 70, 69, 50, 49].map(verdictFor)).toEqual(["strong", "strong", "good", "good", "stretch", "stretch", "weak"]);
  });
});

describe("buildFitMessages", () => {
  it("asks for evidence-based comparison and includes both documents", () => {
    const [system, user] = buildFitMessages({ resumeText: RESUME, yearsExperience: 4.5, job: JOB });
    expect(system.content).toMatch(/actually done/);
    expect(system.content).toMatch(/keyword in a skills list/);
    expect(user.content).toContain("Salesforce Sales Cloud");
    expect(user.content).toContain("4.5 years");
    expect(user.content).toContain("Tableau dashboards for executives");
  });
});

describe("sample review", () => {
  it("reads requirement sentences after the heading", () => {
    const sentences = requirementSentences(JOB.description);
    expect(sentences[0]).toMatch(/^Bachelor's degree/);
    expect(sentences.some((s) => s.includes("Salesforce"))).toBe(true);
    expect(sentences.some((s) => s.startsWith("About the role"))).toBe(false);
  });

  it("marks requirements the resume covers and the ones it doesn't", () => {
    const review = sampleFitReview({ resumeText: RESUME, yearsExperience: 4.5, job: JOB });
    const byText = (t: string) => review.requirements.find((r) => r.text.includes(t))!;
    expect(byText("Strong SQL").met).not.toBe("no");
    expect(byText("Salesforce").met).toBe("no");
    expect(review.summary).toMatch(/^Sample review/);
  });
});

describe("title screen", () => {
  it("numbers the jobs and reads back which to keep", () => {
    const [system, user] = buildScreenMessages({
      targetTitles: ["Business Systems Analyst"],
      yearsExperience: 4,
      resumeText: "Finance systems analyst",
      jobs: [{ title: "Business Systems Analyst", company: "Veeva" }, { title: "Fraud Analyst", company: "Plaid" }],
    });
    expect(system.content).toMatch(/When unsure, keep/);
    expect(user.content).toContain("2. Fraud Analyst at Plaid");
    expect(parseScreen('{"keep": [1, "3", 9, 0]}', 3)).toEqual(new Set([0, 2]));
    expect(parseScreen("no json", 3)).toBeNull();
  });
});
