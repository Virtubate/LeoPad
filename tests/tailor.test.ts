import { describe, expect, it } from "vitest";
import {
  buildMessages,
  keepVerbatim,
  parseTailoredDocument,
  resumeHeader,
  sampleTailoring,
  unverifiedNumbers,
} from "@/lib/tailor";

const RESUME = `RAHUL MUTHAVARAPU
FINANCE SYSTEMS | AI AGENTS
San Diego | rahul@example.com
PROFESSIONAL SUMMARY
Finance systems analyst with 4+ years of hands-on ownership of core
enterprise finance processes.
PROFESSIONAL EXPERIENCE
Technical Product Analyst July 2025 to Present
People Integra · San Diego, California
● Order to Cash (O2C): Redesigned the invoicing dataflow, reducing invoice recognition time by 88% (from 120 days to 14).
● Requirements, testing & controls: Wrote user stories and acceptance criteria, and ran 160+ test scenarios in Jira for SQL
reporting changes.
CERTIFICATIONS
● Certified Scrum Product Owner, Scrum Alliance 2025`;

const entry = (lead: string, text: string, extra: Partial<{ date: string; bullet: boolean }> = {}) => ({ lead, text, date: "", bullet: true, ...extra });

const reply = JSON.stringify({
  sections: [
    { title: "Professional Summary", paragraphs: ["Finance systems analyst with 4+ years of hands-on ownership of core enterprise finance processes."], entries: [], roles: [] },
    {
      title: "Professional Experience", paragraphs: [], entries: [],
      roles: [{
        title: "Technical Product Analyst", dates: "July 2025 to Present", subtitle: "People Integra · San Diego, California",
        entries: [
          entry("Requirements, testing & controls:", "Wrote user stories and acceptance criteria, and ran 160+ test scenarios in Jira for SQL reporting changes."),
          entry("Order to Cash (O2C)", "Redesigned the invoicing dataflow, reducing invoice recognition time by 88% (from 120 days to 14)."),
        ],
      }],
    },
    { title: "Certifications", paragraphs: [], entries: [entry("", "Certified Scrum Product Owner, Scrum Alliance", { date: "2025" })], roles: [] },
  ],
  coverLetter: "Dear Hiring Team,\n\nI build finance systems — and test them.\n\nSincerely,\nRahul",
  changes: ["Moved the testing line up."],
});

describe("parseTailoredDocument", () => {
  it("reads JSON even when wrapped in prose or code fences", () => {
    const doc = parseTailoredDocument("Here you go:\n```json\n" + reply + "\n```");
    expect(doc?.sections).toHaveLength(3);
    expect(doc?.sections[1].roles[0].entries[0].lead).toBe("Requirements, testing & controls");
    expect(doc?.sections[2].entries[0].date).toBe("2025");
  });

  it("keeps the letter's line breaks and takes out dashes used as punctuation", () => {
    expect(parseTailoredDocument(reply)?.coverLetter).toBe("Dear Hiring Team,\n\nI build finance systems, and test them.\n\nSincerely,\nRahul");
  });

  it("rejects replies without any job", () => {
    expect(parseTailoredDocument("not json")).toBeNull();
    expect(parseTailoredDocument(JSON.stringify({ sections: [{ title: "Summary", paragraphs: ["x"] }] }))).toBeNull();
  });
});

describe("keepVerbatim", () => {
  it("accepts text copied from the resume across line wraps and bullets", () => {
    const result = keepVerbatim(parseTailoredDocument(reply)!, RESUME);
    expect(result?.removed).toBe(0);
  });

  it("removes reworded lines and rejects a mostly rewritten resume", () => {
    const doc = parseTailoredDocument(reply)!;
    doc.sections[1].roles[0].entries[1].text = "Cut invoice recognition time 88%.";
    const result = keepVerbatim(doc, RESUME);
    expect(result?.removed).toBe(1);
    expect(result?.doc.sections[1].roles[0].entries).toHaveLength(1);
    doc.sections[0].paragraphs[0] = "Seasoned, results-driven analyst.";
    doc.sections[2].entries[0].text = "Scrum certified";
    expect(keepVerbatim(doc, RESUME)).toBeNull();
  });
});

describe("resumeHeader", () => {
  it("takes the name, tagline and contact line as written", () => {
    expect(resumeHeader(RESUME, "Rahul")).toEqual({ name: "RAHUL MUTHAVARAPU", tagline: "FINANCE SYSTEMS | AI AGENTS", contact: "San Diego | rahul@example.com" });
  });
});

describe("unverifiedNumbers", () => {
  it("flags numbers the resume never mentions", () => {
    const doc = parseTailoredDocument(reply)!;
    expect(unverifiedNumbers(doc, RESUME)).toEqual([]);
    expect(unverifiedNumbers({ ...doc, coverLetter: "I have 7 years of experience and saved $2,000,000." }, RESUME)).toEqual(["7", "2000000"]);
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
    expect(system.content).toMatch(/word for word/);
    expect(user.content).toContain("Focus role: Product Owner");
    expect(user.content).toContain("120 days to 14");
  });
});

describe("sampleTailoring", () => {
  it("only reuses the resume's own lines", () => {
    const doc = sampleTailoring(
      { resumeText: RESUME, fullName: "Rahul", focusRole: "Product Owner", job: { title: "Product Owner", company: "Acme", description: "Write user stories in Jira and SQL." } },
      ["user stories", "Jira", "SQL", "Tableau"],
    );
    const lines = doc.sections[0].roles[0].entries;
    for (const line of lines) expect(RESUME).toContain(line.text);
    expect(lines[0].text).toContain("user stories");
  });
});
