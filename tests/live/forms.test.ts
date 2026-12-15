import { chromium } from "playwright-core";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { resolveAnswer } from "@/lib/answers/rules";
import { fillAdapter } from "@/lib/apply/forms";
import { coverLetterPlaceOnSite } from "@/lib/apply/forms/places";
import { EMPTY_APPLICATION_PROFILE, type ApplicationProfile } from "@/lib/profile/application-profile";

vi.mock("server-only", () => ({}));

/**
 * Fills real application forms in a local browser with a made-up candidate and never submits:
 * the check that a site's form still works with its adapter. No database and no AI; a question the
 * rules can't answer gets a stand-in so the rest of the form is exercised, and is listed.
 *
 *   npm run test:forms -- greenhouse:reddit:8359289 lever:veeva:<id>
 *
 * Needs Playwright's Chromium (`npx playwright-core install chromium`) and job keys that are still open.
 */
const jobs = (process.env.LEOPAD_FORMS ?? "").split(/[\s,]+/).filter(Boolean);

const profile: ApplicationProfile = {
  ...EMPTY_APPLICATION_PROFILE,
  contact: {
    ...EMPTY_APPLICATION_PROFILE.contact,
    firstName: "Ada", lastName: "Byron", preferredFirstName: "Ada", email: "ada.byron.test@example.com", phone: "6195550123",
    addressLine1: "1 Main St", city: "San Diego", state: "CA", postalCode: "92101",
  },
  links: { linkedin: "https://www.linkedin.com/in/ada-byron-test", website: "", github: "" },
  workAuth: { authorizedUS: "yes", visaStatus: "F-1 STEM OPT", sponsorshipNow: "no", sponsorshipFuture: "yes", details: "" },
  preferences: { ...EMPTY_APPLICATION_PROFILE.preferences, relocate: "yes", workModes: ["Remote", "Hybrid", "On-site"] },
  background: { ...EMPTY_APPLICATION_PROFILE.background, currentEmployer: "Analytical Engines", currentTitle: "Product Analyst", yearsExperience: "5", currentStart: "July 2025" },
  standard: { ...EMPTY_APPLICATION_PROFILE.standard, over18: "yes", backgroundCheck: "yes", nonCompete: "no", relativesAtCompany: "no" },
  eeo: { gender: "Male", hispanicLatino: "No", race: "Asian", veteran: "I am not a protected veteran", disability: "No, I do not have a disability" },
};

describe.skipIf(!jobs.length)("application forms, filled without submitting", () => {
  for (const jobKey of jobs) {
    it(jobKey, async () => {
      const pdf = await PDFDocument.create();
      pdf.addPage().drawText("Ada Byron, test resume");
      const file = Buffer.from(await pdf.save());
      const leftToAi: string[] = [];
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
        const result = await fillAdapter(jobKey)!.fill(page, jobKey, {
          profile,
          answer: async (question, required = true) => {
            const answer = resolveAnswer(question, profile, new Map(), jobKey.split(":")[1]);
            if (answer !== null || !required) return answer;
            leftToAi.push(question.label.slice(0, 100));
            return question.options.find((o) => /^no\b/i.test(o)) ?? question.options[0] ?? "Test answer for a dry run.";
          },
          currentStart: { month: "July", year: "2025" },
          resume: { name: "Ada_Byron_Resume.pdf", buffer: file },
          coverLetter: { name: "Ada_Byron_Cover_Letter.pdf", buffer: file, text: "Dear hiring team,\n\nThis is a test cover letter for a dry run.\n\nAda Byron" },
          coverLetterPlace: (await coverLetterPlaceOnSite(jobKey)) === true,
          submit: false,
          getCode: async () => null,
        });
        console.log([
          `${jobKey}: ${result.status}. ${result.reason} Place for a cover letter: ${result.coverLetterSlot ? "yes" : "no"}.`,
          ...result.answers.map((a) => `  ${a.label.slice(0, 80)} => ${a.value.slice(0, 70)}`),
          ...leftToAi.map((label) => `  (the rules had no answer, AI would be asked) ${label}`),
        ].join("\n"));
        expect(result.reason).toBe("Filled the form without submitting.");
      } finally {
        await browser.close();
      }
    }, 240_000);
  }
});
