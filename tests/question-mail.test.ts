import { describe, expect, it } from "vitest";
import { parseDrafts } from "@/lib/answers/prompts";
import {
  digestEmail, digestTag, extractReply, isReply, matchOption, parseDigestReply, parseDigestTag, parseQuestionTag, questionTag,
} from "@/lib/answers/question-mail";
import { extractPdfText } from "@/lib/profile/resume";
import { renderCoverLetterPdf } from "@/lib/documents/resume-pdf";
import type { TailoredDocument } from "@/lib/documents/tailor";

const ID = "3f2b8c1e-9d4a-4c7b-8e2f-1a2b3c4d5e6f";

describe("question emails", () => {
  it("still recognizes replies to the earlier one-question emails", () => {
    const subject = `LeoPad needs an answer: Are you willing to relocate? ${questionTag(ID)}`;
    expect(parseQuestionTag(`Re: ${subject}`)).toBe(ID);
    expect(parseDigestTag(subject)).toBeNull();
    expect(parseQuestionTag("Your application to Verkada")).toBeNull();
  });

  it("finds the digest id in the subject of LeoPad's email and of a reply", () => {
    const { subject } = digestEmail(ID, [{ label: "Relocate?", options: ["Yes", "No"] }], null);
    expect(subject).toContain(digestTag(ID));
    expect(parseDigestTag(`Re: ${subject}`)).toBe(ID);
    expect(parseQuestionTag(subject)).toBeNull();
  });

  it("tells a reply from the original", () => {
    expect(isReply("Re: LeoPad needs an answer")).toBe(true);
    expect(isReply("LeoPad needs an answer")).toBe(false);
  });

  it("keeps only what was typed above the quoted message", () => {
    const body = "Yes, happy to relocate\n\nOn Sat, Dec 12, 2026 at 3:40 PM LeoPad <me@gmail.com> wrote:\n> An application form asked...";
    expect(extractReply(body)).toBe("Yes, happy to relocate");
    expect(extractReply("2\n> Choices:\n> 1. Yes")).toBe("2");
  });

  it("puts every question for a job in one email, numbered, with lettered choices", () => {
    const { subject, text } = digestEmail(
      ID,
      [{ label: "How did you hear about us?", options: ["LinkedIn", "Career Page"] }, { label: "Notice period?", options: [] }],
      { title: "Engineer", company: "Coinbase" },
    );
    expect(subject).toContain("2 answers for Engineer at Coinbase");
    expect(text).toContain("1. How did you hear about us?\n   a) LinkedIn\n   b) Career Page");
    expect(text).toContain("2. Notice period?");
  });

  it("links to the answer page and names the company in place of [Company]", () => {
    const link = "https://leopad.vercel.app/answer/abc.def";
    const { text, html } = digestEmail(ID, [{ label: "Have you interviewed at [Company] before? <b>", options: ["Yes", "No"] }], { title: "Analyst", company: "Anthropic" }, link);
    expect(text).toContain(link);
    expect(text).toContain("1. Have you interviewed at Anthropic before?");
    expect(html).toContain(`href="${link}"`);
    expect(html).toContain("&lt;b&gt;");
    expect(html).not.toContain("<b>");
  });
});

describe("parseDigestReply", () => {
  const questions = [{ options: ["LinkedIn", "Career Page", "Referral"] }, { options: [] }, { options: ["Yes", "No"] }];

  it("reads one numbered answer per line, by letter or text", () => {
    const body = "1: b\n2. Two weeks after an offer\n3) no\n\nOn Sat, Dec 12, 2026 LeoPad wrote:\n> 1: b";
    expect(parseDigestReply(body, questions)).toEqual(["Career Page", "Two weeks after an offer", "No"]);
  });

  it("leaves out skipped and unmatched answers", () => {
    expect(parseDigestReply("1 - maybe\n3: yes", questions)).toEqual([null, null, "Yes"]);
  });

  it("joins a free-text answer that runs over several lines", () => {
    expect(parseDigestReply("2: I can start\nin January", questions)[1]).toBe("I can start in January");
  });

  it("ignores the quoted original", () => {
    expect(parseDigestReply("> 1: a\n> 3: Yes", questions)).toEqual([null, null, null]);
  });
});

describe("parseDrafts", () => {
  it("keeps written answers and the model's declines, in question order", () => {
    const reply = '```json\n{"answers": [{"n": 2, "answer": null}, {"n": 1, "answer": "Coinbase is building an open financial system, and I have spent five years on payments data."}]}\n```';
    expect(parseDrafts(reply, 2)).toEqual(["Coinbase is building an open financial system, and I have spent five years on payments data.", null]);
  });
  it("ignores unusable replies", () => {
    expect(parseDrafts("sorry", 2)).toEqual([null, null]);
    expect(parseDrafts('{"answers": [{"n": 5, "answer": "Long enough answer text here."}, {"n": 1, "answer": "ok"}]}', 2)).toEqual([null, null]);
  });
});

describe("matchOption", () => {
  const options = ["Yes", "No", "I don't wish to answer"];
  it("accepts a number, exact text, or a unique prefix", () => {
    expect(matchOption("2", options)).toBe("No");
    expect(matchOption("yes", options)).toBe("Yes");
    expect(matchOption("I don't", options)).toBe("I don't wish to answer");
    expect(matchOption("b", options)).toBe("No");
    expect(matchOption("c)", options)).toBe("I don't wish to answer");
  });
  it("rejects replies that match no single choice", () => {
    expect(matchOption("maybe", options)).toBeNull();
    expect(matchOption("9", options)).toBeNull();
    expect(matchOption("", options)).toBeNull();
  });
  it("takes free text as is", () => {
    expect(matchOption("Two weeks after an offer", [])).toBe("Two weeks after an offer");
  });
});

describe("extractPdfText", () => {
  it("leaves the uploaded bytes intact so the PDF itself can be stored", async () => {
    const doc: TailoredDocument = {
      version: 2, header: { name: "", tagline: "", contact: "" }, sections: [], changes: [],
      coverLetter: "Analyst with ten years of experience in reporting and SQL dashboards.",
    };
    const bytes = await renderCoverLetterPdf("Jane Doe", doc);
    const size = bytes.length;
    expect(await extractPdfText(bytes)).toContain("JANE DOE");
    expect(bytes.length).toBe(size);
  });
});

describe("renderCoverLetterPdf", () => {
  it("writes a PDF", async () => {
    const doc: TailoredDocument = {
      version: 2, header: { name: "Jane Doe", tagline: "", contact: "me@example.com" }, sections: [], changes: [],
      coverLetter: "Dear hiring team,\n\nI build data pipelines.\n\nThank you.",
    };
    const bytes = await renderCoverLetterPdf("Jane Doe", doc);
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
  });
});
