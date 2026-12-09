import { describe, expect, it } from "vitest";
import { buildMessages, parseTailoredDocument, sampleTailoring, unverifiedNumbers } from "@/lib/tailor";

const RESUME = `RAHUL MUTHAVARAPU
San Diego | rahul@example.com
Technical Product Analyst, People Integra, Jul 2025 - Present
Redesigned the invoicing dataflow, reducing invoice recognition time by 88% (from 120 days to 14).
Wrote user stories and acceptance criteria, and ran 160+ test scenarios in Jira for SQL reporting changes.
Certified Scrum Product Owner, 2025`;

const reply = JSON.stringify({
  headline: "Product Owner",
  contact: "San Diego | rahul@example.com",
  summary: "Product-minded analyst who turns business problems into shipped requirements.",
  skills: ["user stories", "Jira", "SQL"],
  experience: [{
    title: "Technical Product Analyst", company: "People Integra", location: "San Diego", dates: "Jul 2025 - Present",
    bullets: ["Cut invoice recognition time 88% (120 days to 14).", "Ran 160+ test scenarios."],
  }],
  education: [],
  certifications: ["Certified Scrum Product Owner, 2025"],
  coverLetter: "Dear hiring team,\n\nI would like to apply.",
  changes: ["Led with backlog work."],
});

describe("parseTailoredDocument", () => {
  it("reads JSON even when wrapped in prose or code fences", () => {
    const doc = parseTailoredDocument("Here you go:\n```json\n" + reply + "\n```");
    expect(doc?.headline).toBe("Product Owner");
    expect(doc?.experience[0].bullets).toHaveLength(2);
    expect(doc?.certifications).toEqual(["Certified Scrum Product Owner, 2025"]);
  });

  it("rejects replies without a summary or experience", () => {
    expect(parseTailoredDocument("not json")).toBeNull();
    expect(parseTailoredDocument(JSON.stringify({ summary: "x", experience: [] }))).toBeNull();
  });

  it("drops fields of the wrong type", () => {
    const doc = parseTailoredDocument(
      JSON.stringify({ summary: "ok", skills: "SQL", experience: [{ title: "Analyst", bullets: [1, "Did things"] }] }),
    );
    expect(doc?.skills).toEqual([]);
    expect(doc?.experience[0].bullets).toEqual(["Did things"]);
  });
});

describe("unverifiedNumbers", () => {
  it("flags numbers the resume never mentions", () => {
    const doc = parseTailoredDocument(reply)!;
    expect(unverifiedNumbers(doc, RESUME)).toEqual([]);
    const inflated = { ...doc, summary: "Analyst with 7 years of experience who saved $2,000,000." };
    expect(unverifiedNumbers(inflated, RESUME)).toEqual(["7", "2000000"]);
  });
});

describe("buildMessages", () => {
  it("puts the rules in the system message and the resume in the user message", () => {
    const [system, user] = buildMessages({
      resumeText: RESUME,
      fullName: "Rahul",
      focusRole: "Product Owner",
      job: { title: "Product Analyst", company: "Lambda", description: "Own the backlog." },
    });
    expect(system.content).toMatch(/Never add employers/);
    expect(user.content).toContain("Focus role: Product Owner");
    expect(user.content).toContain("120 days to 14");
  });
});

describe("sampleTailoring", () => {
  it("only reuses the resume's own lines", () => {
    const doc = sampleTailoring(
      {
        resumeText: RESUME,
        fullName: "Rahul",
        focusRole: "Product Owner",
        job: { title: "Product Owner", company: "Acme", description: "Write user stories in Jira and SQL." },
      },
      ["user stories", "Jira", "SQL", "Tableau"],
    );
    expect(doc.skills.slice(0, 3)).toEqual(["user stories", "Jira", "SQL"]);
    for (const bullet of doc.experience[0].bullets) expect(RESUME).toContain(bullet);
    expect(doc.experience[0].bullets[0]).toContain("user stories");
  });
});
