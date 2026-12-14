import { describe, expect, it } from "vitest";
import {
  buildMessages,
  acceptableRewording,
  checkWording,
  keywordCoverage,
  letterProblems,
  parseLetterFix,
  parseTailoredDocument,
  resumeHeader,
  sampleTailoring,
  tailoredHeader,
  unverifiedNumbers,
} from "@/lib/documents/tailor";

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

describe("checkWording", () => {
  const O2C = "Order to Cash (O2C): Redesigned the invoicing dataflow, reducing invoice recognition time by 88% (from 120 days to 14).";

  it("accepts text copied from the resume across line wraps and bullets", () => {
    const result = checkWording(parseTailoredDocument(reply)!, RESUME);
    expect(result?.removed).toBe(0);
    expect(result?.doc.edits).toEqual([]);
  });

  it("keeps an acceptable rewording and records it", () => {
    const doc = parseTailoredDocument(reply)!;
    doc.sections[1].roles[0].entries[1] = { lead: "Order to Cash (O2C)", text: "Rebuilt the invoice data pipeline, cutting invoice recognition time by 88% (from 120 days to 14).", date: "", bullet: true, from: O2C };
    const result = checkWording(doc, RESUME)!;
    expect(result.doc.sections[1].roles[0].entries[1].text).toContain("Rebuilt the invoice data pipeline");
    expect(result.doc.edits).toEqual([{ where: "Technical Product Analyst, People Integra · San Diego, California", before: O2C, after: `Order to Cash (O2C): ${doc.sections[1].roles[0].entries[1].text}` }]);
  });

  it("puts back the original when a rewording invents a number or sounds machine-made", () => {
    const doc = parseTailoredDocument(reply)!;
    doc.sections[1].roles[0].entries[1] = { lead: "Order to Cash (O2C)", text: "Spearheaded a redesign that cut recognition time by 95%.", date: "", bullet: true, from: O2C };
    const result = checkWording(doc, RESUME)!;
    expect(result.doc.sections[1].roles[0].entries[1]).toMatchObject({ lead: "Order to Cash (O2C)", text: "Redesigned the invoicing dataflow, reducing invoice recognition time by 88% (from 120 days to 14)." });
    expect(result.doc.edits).toEqual([]);
  });

  it("removes invented lines and rejects a mostly rewritten resume", () => {
    const doc = parseTailoredDocument(reply)!;
    doc.sections[1].roles[0].entries[1].text = "Cut invoice recognition time 88%.";
    const result = checkWording(doc, RESUME);
    expect(result?.removed).toBe(1);
    expect(result?.doc.sections[1].roles[0].entries).toHaveLength(1);
    doc.sections[1].roles[0].title = "Head of Finance";
    doc.sections[2].entries[0].text = "Scrum certified";
    expect(checkWording(doc, RESUME)).toBeNull();
  });

  it("accepts a rewritten summary that claims nothing new", () => {
    const doc = parseTailoredDocument(reply)!;
    doc.sections[0].paragraphs[0] = "Finance systems analyst with 4+ years owning order to cash and reporting for growing teams.";
    const result = checkWording(doc, RESUME)!;
    expect(result.doc.sections[0].paragraphs).toHaveLength(1);
    expect(result.doc.edits?.[0].before).toBe("Finance systems analyst with 4+ years of hands-on ownership of core enterprise finance processes.");
    doc.sections[0].paragraphs[0] = "Finance analyst with 9 years of experience.";
    expect(checkWording(doc, RESUME)?.doc.sections[0].paragraphs).toHaveLength(0);
  });
});

describe("acceptableRewording", () => {
  it("rejects longer, dashed or number-changing rewordings", () => {
    expect(acceptableRewording("Ran 160+ test scenarios in Jira.", "Ran 160+ test scenarios in Jira for releases.")).toBe(true);
    expect(acceptableRewording("Ran 160+ test scenarios in Jira.", "Ran 200 test scenarios in Jira.")).toBe(false);
    expect(acceptableRewording("Ran 160+ test scenarios in Jira.", "Ran 160+ test scenarios — in Jira.")).toBe(false);
    expect(acceptableRewording("Ran tests.", "Ran a very long list of test scenarios across many systems and teams every week.")).toBe(false);
  });
});

describe("tailoredHeader", () => {
  const original = { name: "RAHUL", tagline: "FINANCE SYSTEMS | AI AGENTS", contact: "San Diego" };
  it("uses a plain job-specific tagline and records the change", () => {
    const r = tailoredHeader(original, "FINANCE SYSTEMS | DATA PRODUCTS", RESUME);
    expect(r.header.tagline).toBe("FINANCE SYSTEMS | DATA PRODUCTS");
    expect(r.edit?.before).toBe("FINANCE SYSTEMS | AI AGENTS");
  });
  it("keeps the original when the new one invents numbers or is empty", () => {
    expect(tailoredHeader(original, "10 YEARS IN FINANCE", RESUME).header.tagline).toBe(original.tagline);
    expect(tailoredHeader(original, "", RESUME).edit).toBeNull();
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
    expect(system.content).toMatch(/Reword 6 to 10 bullets/);
    expect(system.content).toContain('Start with "Dear Lambda team,"');
    expect(user.content).toContain("Focus role: Product Owner");
    expect(user.content).toContain("120 days to 14");
  });
});

describe("keywordCoverage", () => {
  it("marks the posting terms the tailored resume uses, ignoring the letter", () => {
    const doc = parseTailoredDocument(JSON.parse(JSON.stringify(reply)).replace('"changes"', '"keywords":["acceptance criteria","Order to Cash","NetSuite"],"missing":["Workday"],"changes"'))!;
    doc.coverLetter = "I know NetSuite.";
    expect(keywordCoverage(doc)).toEqual([
      { term: "acceptance criteria", covered: true },
      { term: "Order to Cash", covered: true },
      { term: "NetSuite", covered: false },
    ]);
    expect(doc.missing).toEqual(["Workday"]);
  });
});

describe("letterProblems", () => {
  const good = "Dear Lambda team,\n\nI cut invoice recognition time by 88%. Lambda's finance team needs that kind of fix.\n\nSincerely,\nRahul";

  it("passes a direct letter that names the company", () => {
    expect(letterProblems(good, "Lambda")).toEqual([]);
  });

  it("flags stock phrases, banned words and a letter that never names the company", () => {
    const problems = letterProblems("Dear Hiring Team,\n\nI am applying for the role. Your posting asks for SQL. I am passionate about data.\n\nThank you for your time and consideration.", "Lambda");
    expect(problems).toEqual(expect.arrayContaining([
      'uses the stock phrase "i am applying"',
      'uses the stock phrase "your posting"',
      'uses the stock phrase "thank you for your time"',
      'uses the word "passionate"',
      "never names Lambda",
    ]));
  });

  it("reads the fixed letter from the reply", () => {
    expect(parseLetterFix(JSON.stringify({ coverLetter: good }))).toBe(good);
    expect(parseLetterFix("no json")).toBe("");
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
