import { describe, expect, it } from "vitest";
import { EMPTY_APPLICATION_PROFILE } from "@/lib/profile/application-profile";
import { conflictReason, workModeOf } from "@/lib/apply/rules";
import { greenhouseIds } from "@/lib/apply/forms/greenhouse";
import { ashbyIds } from "@/lib/apply/forms/ashby";
import { cardQuestions } from "@/lib/apply/forms/lever";
import { queueDay, retryAt, validTimeZone } from "@/lib/apply/top";
import { formSource } from "@/lib/apply/form-sources";
import { isLive } from "@/lib/core/live";
import { classifyEmail, extractCode, matchApplication } from "@/lib/inbox/classify";
import { extractPdfText } from "@/lib/profile/resume";
import { renderResumePdf } from "@/lib/documents/resume-pdf";

describe("classifyEmail", () => {
  it("recognizes the replies a candidate gets", () => {
    expect(classifyEmail("Thank you for applying to Verkada", "We have received your application.")).toBe("confirmation");
    expect(classifyEmail("Your application", "Unfortunately, we have decided to move forward with other candidates.")).toBe("rejection");
    expect(classifyEmail("Next steps", "We'd love to schedule a call with the hiring manager.")).toBe("interview");
    expect(classifyEmail("Security code for your application", "Copy and paste this code: 8XkP2qLm")).toBe("verification_code");
    expect(classifyEmail("Weekly newsletter", "Here is what's new this week.")).toBe("other");
  });

  it("reads a Greenhouse security code", () => {
    expect(extractCode("Security code for your application to Verkada", "Copy and paste this code into the security code field on your application: 8XkP2qLm")).toBe("8XkP2qLm");
  });
});

describe("matchApplication", () => {
  const known = [
    { jobKey: "greenhouse:verkada:1", company: "Verkada" },
    { jobKey: "greenhouse:databricks:2", company: "Databricks" },
  ];
  it("ties a reply to the company that sent it", () => {
    const email = { fromAddress: "no-reply@verkada.com", fromName: "Verkada Recruiting", subject: "Your application", body: "" };
    expect(matchApplication(email, known)).toBe("greenhouse:verkada:1");
  });
  it("returns null when nothing matches", () => {
    const email = { fromAddress: "hello@example.com", fromName: "Example", subject: "Hi", body: "" };
    expect(matchApplication(email, known)).toBeNull();
  });
});

describe("conflictReason", () => {
  const profile = structuredClone(EMPTY_APPLICATION_PROFILE);
  profile.contact.city = "San Diego";
  profile.workAuth.sponsorshipNow = "yes";
  profile.preferences.workModes = ["Remote", "Hybrid"];
  profile.preferences.relocate = "yes";

  it("skips jobs that won't sponsor a visa holder", () => {
    const job = { remote: true, location: "Remote", description: "We are unable to sponsor visas for this role." };
    expect(conflictReason(job, profile, true)).toMatch(/sponsor/);
  });
  it("skips on-site jobs when the candidate only takes remote or hybrid", () => {
    const job = { remote: false, location: "San Mateo, CA", description: "This role is on-site in our office 5 days a week." };
    expect(workModeOf(job)).toBe("On-site");
    expect(conflictReason(job, profile, true)).toMatch(/on-site/);
  });
  it("lets a matching job through", () => {
    const job = { remote: true, location: "Remote - US", description: "Build business systems." };
    expect(conflictReason(job, profile, true)).toBeNull();
  });
});

describe("auto-apply helpers", () => {
  it("parses Greenhouse job keys", () => {
    expect(greenhouseIds("greenhouse:verkada:5116424007")).toEqual({ board: "verkada", id: "5116424007" });
    expect(greenhouseIds("lever:acme:1")).toBeNull();
  });

  it("renders a tailored resume as a PDF", async () => {
    const pdf = await renderResumePdf("Rahul M", {
      version: 2,
      header: { name: "RAHUL M", tagline: "SYSTEMS | DATA", contact: "San Diego, CA | linkedin.com/in/rahul" },
      sections: [
        { title: "Summary", paragraphs: ["Analyst with ERP experience — “quoted”."], entries: [], roles: [] },
        { title: "Skills", paragraphs: [], entries: [{ lead: "Data", text: "SQL, NetSuite", date: "", bullet: false }], roles: [] },
        {
          title: "Experience", paragraphs: [], entries: [],
          roles: [{ title: "Analyst", dates: "2021–2024", subtitle: "Acme · San Diego", entries: [{ lead: "Ops", text: "Did things ✓ ".repeat(30), date: "", bullet: true }] }],
        },
      ],
      coverLetter: "", changes: [],
    });
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe("%PDF-");
    expect(await extractPdfText(pdf)).toContain("Did things");
  });
});

describe("form sources", () => {
  it("knows which job boards LeoPad can fill", () => {
    expect(formSource("greenhouse:stripe:123")).toBe("greenhouse");
    expect(formSource("ashby:lambda:c0116ab6")).toBe("ashby");
    // Lever is paused: its captcha stops every automated browser.
    expect(formSource("lever:veeva:593dd7a0")).toBeNull();
    expect(formSource("workday:acme:1")).toBeNull();
    expect(formSource("ashby:lambda")).toBeNull();
    expect(ashbyIds("ashby:lambda:c0116ab6")).toEqual({ board: "lambda", id: "c0116ab6" });
    expect(ashbyIds("lever:veeva:1")).toBeNull();
  });

  it("names Lever card questions the way the form does", () => {
    const questions = cardQuestions([
      {
        id: "card-1",
        fields: [
          { type: "multiple-choice", text: "Do you require  sponsorship?", required: true, options: [{ text: "Yes" }, { text: "No" }] },
          { type: "textarea", text: "Anything else?", required: false },
        ],
      },
    ]);
    expect(questions).toEqual([
      { name: "cards[card-1][field0]", type: "multiple-choice", label: "Do you require sponsorship?", required: true, options: ["Yes", "No"] },
      { name: "cards[card-1][field1]", type: "textarea", label: "Anything else?", required: false, options: [] },
    ]);
  });
});

describe("isLive", () => {
  it("is on only when the deployment says so", () => {
    const before = process.env.LEOPAD_LIVE;
    try {
      delete process.env.LEOPAD_LIVE;
      expect(isLive()).toBe(false);
      for (const value of ["", "0", "true", "yes"]) {
        process.env.LEOPAD_LIVE = value;
        expect(isLive()).toBe(false);
      }
      process.env.LEOPAD_LIVE = "1";
      expect(isLive()).toBe(true);
    } finally {
      if (before === undefined) delete process.env.LEOPAD_LIVE;
      else process.env.LEOPAD_LIVE = before;
    }
  });
});

describe("retryAt", () => {
  const at = new Date("2026-12-14T08:00:00Z");
  const hoursLater = (d: Date) => (d.getTime() - at.getTime()) / 3_600_000;

  it("tries a job again the same day after one failure, and waits three days after two", () => {
    expect(hoursLater(retryAt("failed", at, 1))).toBe(6);
    expect(hoursLater(retryAt("failed", at, 2))).toBe(72);
    expect(hoursLater(retryAt("failed", at, 5))).toBe(72);
  });

  it("leaves a skipped job alone for a week", () => {
    expect(hoursLater(retryAt("skipped", at, 0))).toBe(168);
  });
});

describe("validTimeZone", () => {
  it("accepts time zone names and nothing else", () => {
    expect(validTimeZone("America/Los_Angeles")).toBe(true);
    expect(validTimeZone("Asia/Kolkata")).toBe(true);
    expect(validTimeZone("Mars/Olympus")).toBe(false);
    expect(validTimeZone("'; drop table users; --")).toBe(false);
    expect(validTimeZone("")).toBe(false);
    expect(validTimeZone(7)).toBe(false);
  });
});

describe("queueDay", () => {
  it("spreads the queue over days by the daily limit", () => {
    expect(queueDay(0, 10, 3)).toBe(0);
    expect(queueDay(2, 10, 3)).toBe(0);
    expect(queueDay(3, 10, 3)).toBe(1);
    expect(queueDay(12, 10, 3)).toBe(1);
    expect(queueDay(13, 10, 3)).toBe(2);
    expect(queueDay(0, 10, 0)).toBe(1);
  });
});
