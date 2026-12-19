import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY_APPLICATION_PROFILE } from "@/lib/profile/application-profile";
import { conflictReason, workModeOf } from "@/lib/apply/rules";
import { greenhouseIds } from "@/lib/apply/forms/greenhouse";
import { ashbyIds, isEmployerLimit } from "@/lib/apply/forms/ashby";
import { cardQuestions } from "@/lib/apply/forms/lever";
import { queueDay, retryAt, validTimeZone } from "@/lib/apply/top";
import { formSource } from "@/lib/apply/form-sources";
import { fillAdapter, formAdapter, sendAdapter, trialSources } from "@/lib/apply/forms";
import type { Page } from "playwright-core";
import { waitForOutcome } from "@/lib/apply/forms/captcha";
import { hcaptchaAnswer, recaptchaAnswer } from "@/lib/apply/forms/captcha-service";
import { isLive } from "@/lib/core/live";
import { classifyEmail, extractCode, matchApplication } from "@/lib/inbox/classify";
import { extractPdfText } from "@/lib/profile/resume";
import { renderResumePdf } from "@/lib/documents/resume-pdf";
import { contactLinks } from "@/lib/documents/contact-links";

/** The addresses a PDF's clickable links open, in page order. */
async function pdfLinks(data: Uint8Array): Promise<string[]> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const links: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    for (const a of await (await pdf.getPage(n)).getAnnotations()) if (a.url) links.push(a.url);
  }
  return links;
}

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
  it("tells an employer's cap on applications from other refusals", () => {
    expect(isEmployerLimit("Thank you for considering Ramp! You have reached your application limit. To ensure the best possible candidate experience, we limit applications to our Product department a total of 2 over a span of 60 days.")).toBe(true);
    expect(isEmployerLimit("To ensure a fair and focused hiring process, we limit the number of applications so our team can give each one the thoughtful consideration it deserves. If you’ve reached this limit, we encourage you to revisit our open roles in the future.")).toBe(true);
    expect(isEmployerLimit("There was a problem verifying this submission with CAPTCHA. Please try turning off your ad blocker or try again later.")).toBe(false);
    expect(isEmployerLimit("Something went wrong. Please try again.")).toBe(false);
  });

  it("parses Greenhouse job keys", () => {
    expect(greenhouseIds("greenhouse:verkada:5116424007")).toEqual({ board: "verkada", id: "5116424007" });
    expect(greenhouseIds("lever:acme:1")).toBeNull();
  });

  it("renders a tailored resume as a PDF", async () => {
    const pdf = await renderResumePdf("Rahul M", {
      version: 2,
      header: { name: "RAHUL M", tagline: "SYSTEMS | DATA", contact: "San Diego, CA | (619) 555-0100 | rahul@example.com | linkedin.com/in/rahul" },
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
    // The email and LinkedIn address in the header open when clicked; the text an ATS reads is unchanged.
    expect(await pdfLinks(pdf)).toEqual(["mailto:rahul@example.com", "https://linkedin.com/in/rahul"]);
    const text = await extractPdfText(pdf);
    expect(text).toContain("rahul@example.com");
    expect(text).toContain("linkedin.com/in/rahul");
  });

  it("finds the email and web addresses in a contact line, whatever separates them", () => {
    expect(contactLinks("San Diego, CA | (619) 555-0100")).toEqual([{ text: "San Diego, CA | (619) 555-0100" }]);
    expect(contactLinks("ada.b+jobs@example.com • www.linkedin.com/in/ada-b/ • https://ada.example/cv (portfolio).")).toEqual([
      { text: "ada.b+jobs@example.com", link: "mailto:ada.b+jobs@example.com" },
      { text: " • " },
      { text: "www.linkedin.com/in/ada-b/", link: "https://www.linkedin.com/in/ada-b/" },
      { text: " • " },
      { text: "https://ada.example/cv", link: "https://ada.example/cv" },
      { text: " (portfolio)." },
    ]);
    expect(contactLinks("LinkedIn: linkedin.com/in/ada, GitHub: github.com/ada.")).toEqual([
      { text: "LinkedIn: " },
      { text: "linkedin.com/in/ada", link: "https://linkedin.com/in/ada" },
      { text: ", GitHub: " },
      { text: "github.com/ada", link: "https://github.com/ada" },
      { text: "." },
    ]);
  });
});

describe("the captcha service", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  /** A stand-in for the captcha service that gives each call the next reply in the list. */
  function service(replies: Record<string, unknown>[]) {
    const calls: { path: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
      calls.push({ path: new URL(url).pathname, body: JSON.parse(init.body) });
      return { json: async () => replies[Math.min(calls.length - 1, replies.length - 1)] };
    });
    return calls;
  }

  it("asks nothing of the service without a key", async () => {
    vi.stubEnv("YESCAPTCHA_API_KEY", "");
    const calls = service([]);
    expect(await hcaptchaAnswer("https://jobs.lever.co/acme/1/apply", "site-key")).toEqual({ problem: "no captcha service key" });
    expect(calls).toEqual([]);
  });

  it("creates a task and waits for its answer", async () => {
    vi.stubEnv("YESCAPTCHA_API_KEY", "test-key");
    vi.useFakeTimers();
    const calls = service([{ errorId: 0, taskId: "t1" }, { errorId: 0, status: "processing" }, { errorId: 0, status: "ready", solution: { gRecaptchaResponse: "the-answer" } }]);
    const answer = hcaptchaAnswer("https://jobs.lever.co/acme/1/apply", "site-key");
    await vi.advanceTimersByTimeAsync(7000);
    expect(await answer).toEqual({ token: "the-answer" });
    expect(calls.map((c) => c.path)).toEqual(["/createTask", "/getTaskResult", "/getTaskResult"]);
    expect(calls[0].body).toMatchObject({ clientKey: "test-key", task: { websiteURL: "https://jobs.lever.co/acme/1/apply", websiteKey: "site-key" } });
    expect(calls[1].body).toMatchObject({ taskId: "t1" });
  });

  it("reports why there is no answer", async () => {
    vi.stubEnv("YESCAPTCHA_API_KEY", "test-key");
    service([{ errorId: 1, errorCode: "ERROR_ZERO_BALANCE" }]);
    expect(await hcaptchaAnswer("https://x.test", "k")).toEqual({ problem: "the service refused the request (ERROR_ZERO_BALANCE)" });
    vi.useFakeTimers();
    service([{ errorId: 0, taskId: "t1" }, { errorId: 0, status: "processing" }]);
    const slow = hcaptchaAnswer("https://x.test", "k", 10_000);
    await vi.advanceTimersByTimeAsync(13_000);
    expect(await slow).toEqual({ problem: "the service took too long" });
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    expect(await hcaptchaAnswer("https://x.test", "k")).toEqual({ problem: "the service couldn't be reached (TypeError)" });
  });

  it("asks for a reCAPTCHA answer with the action the form named", async () => {
    vi.stubEnv("YESCAPTCHA_API_KEY", "test-key");
    vi.useFakeTimers();
    const calls = service([{ errorId: 0, taskId: "t1" }, { errorId: 0, status: "ready", solution: { gRecaptchaResponse: "the-answer" } }]);
    const answer = recaptchaAnswer("https://jobs.ashbyhq.com/acme/1/application", "site-key", "job_apply_low");
    await vi.advanceTimersByTimeAsync(4000);
    expect(await answer).toEqual({ token: "the-answer" });
    expect(calls[0].body.task).toEqual({
      type: "RecaptchaV3EnterpriseTask", websiteURL: "https://jobs.ashbyhq.com/acme/1/application", websiteKey: "site-key", pageAction: "job_apply_low",
    });
  });

  it("asks the service's second route when the first gives nothing", async () => {
    vi.stubEnv("YESCAPTCHA_API_KEY", "test-key");
    vi.useFakeTimers();
    const calls = service([
      { errorId: 1, errorCode: "ERROR_TASK_TIMEOUT" },
      { errorId: 0, taskId: "t2" },
      { errorId: 0, status: "ready", solution: { gRecaptchaResponse: "second-answer" } },
    ]);
    const answer = recaptchaAnswer("https://x.test", "k", "apply_to_job");
    await vi.advanceTimersByTimeAsync(4000);
    expect(await answer).toEqual({ token: "second-answer" });
    expect(calls.filter((c) => c.path === "/createTask").map((c) => (c.body.task as { type: string }).type)).toEqual(["RecaptchaV3EnterpriseTask", "RecaptchaV3EnterpriseTaskM1"]);
  });
});

describe("waitForOutcome", () => {
  afterEach(() => vi.useRealTimers());

  /** A stand-in page whose clock moves when the code waits, and which shows a picture test while `challenge()` says so. */
  function fakePage(challenge: () => boolean): Page {
    const frame = { isVisible: async () => true, boundingBox: async () => ({ x: 0, y: 0, width: 400, height: 580 }) };
    return {
      waitForTimeout: async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); },
      locator: () => ({ all: async () => (challenge() ? [frame] : []) }),
    } as unknown as Page;
  }
  const idle = { solving: () => false };
  /** An outcome check that passes once `when()` is true. */
  const once = (when: () => boolean) => () => new Promise<void>((resolve) => {
    const timer = setInterval(() => { if (when()) { clearInterval(timer); resolve(); } }, 200);
  });
  const never = () => new Promise<void>(() => undefined);

  it("returns the outcome when no picture test shows, without calling the service", async () => {
    vi.useFakeTimers();
    const run = vi.fn(async () => true);
    const sent = Date.now() + 3000;
    expect(await waitForOutcome(fakePage(() => false), idle, { confirmed: once(() => Date.now() > sent) }, 45_000, { run })).toBe("confirmed");
    expect(run).not.toHaveBeenCalled();
  });

  it("hands a picture test to the service once, then waits for the form's outcome", async () => {
    vi.useFakeTimers();
    let answeredAt = 0;
    const run = vi.fn(async () => { await vi.advanceTimersByTimeAsync(15_000); answeredAt = Date.now(); return true; });
    // The picture test stays on the page, as it does when only hidden; it must not count against the form again.
    const outcome = await waitForOutcome(fakePage(() => true), idle, { confirmed: once(() => answeredAt > 0 && Date.now() > answeredAt + 20_000), rejected: never }, 45_000, { run });
    expect(outcome).toBe("confirmed");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("calls it a captcha, to be tried again, when the service has no answer", async () => {
    vi.useFakeTimers();
    const run = vi.fn(async () => false);
    expect(await waitForOutcome(fakePage(() => true), idle, { confirmed: never }, 45_000, { run })).toBe("captcha");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("never calls a sent form a captcha: no confirmation after the service's answer is a timeout", async () => {
    vi.useFakeTimers();
    expect(await waitForOutcome(fakePage(() => true), idle, { confirmed: never }, 45_000, { run: async () => true })).toBe("timeout");
  });

  it("still gives up on a picture test nobody is solving when no service stands by", async () => {
    vi.useFakeTimers();
    expect(await waitForOutcome(fakePage(() => true), idle, { confirmed: never }, 45_000)).toBe("captcha");
  });
});

describe("form sources", () => {
  it("knows which job boards LeoPad can fill", () => {
    expect(formSource("greenhouse:stripe:123")).toBe("greenhouse");
    expect(formSource("ashby:lambda:c0116ab6")).toBe("ashby");
    // Lever is paused: its captcha stops every automated browser.
    expect(formSource("lever:veeva:593dd7a0")).toBeNull();
    // With a captcha service key, a person can send a Lever job with "Apply now"; the queue still leaves Lever out.
    expect(sendAdapter("lever:veeva:593dd7a0")).toBeNull();
    vi.stubEnv("YESCAPTCHA_API_KEY", "test-key");
    expect(trialSources()).toEqual(["lever"]);
    expect(sendAdapter("lever:veeva:593dd7a0")).toBe(fillAdapter("lever:veeva:593dd7a0"));
    expect(sendAdapter("workday:acme:1")).toBeNull();
    expect(formAdapter("lever:veeva:593dd7a0")).toBeNull();
    vi.unstubAllEnvs();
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

  it("comes back in an hour after a captcha, which is decided anew for every browser", () => {
    expect(hoursLater(retryAt("failed", at, 1, "Tried 3 times. Ashby showed a picture captcha the automated browser couldn't pass."))).toBe(1);
    expect(hoursLater(retryAt("failed", at, 1, "Greenhouse didn't confirm the application."))).toBe(6);
    expect(hoursLater(retryAt("failed", at, 2, "Tried 3 times. Ashby showed a picture captcha the automated browser couldn't pass."))).toBe(72);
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
