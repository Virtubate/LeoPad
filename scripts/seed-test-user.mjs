// Creates (or refreshes) the made-up test user on a local dev server, through the same routes the
// app uses: sign up, upload a resume, fill in Settings, turn on AI reviews and auto-apply.
// All pipeline testing is done as this user, never as a real one.
//   node --env-file=.env.local scripts/seed-test-user.mjs [http://localhost:3005]
// The sign-in is kept in .leopad-test-user (not in git).
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { PDFDocument, StandardFonts } from "pdf-lib";

const base = new URL(process.argv[2] ?? "http://localhost:3005");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) {
  console.error("The test user is only created on a local dev server.");
  process.exit(1);
}

const FILE = ".leopad-test-user";
const saved = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : null;
const user = saved ?? { email: "ada.byron.test@example.com", password: `${randomBytes(18).toString("base64url")}aA1!` };
if (!saved) writeFileSync(FILE, JSON.stringify(user), { mode: 0o600 });

let cookie = "";
async function post(path, body, headers = {}) {
  const json = !(body instanceof FormData);
  const resp = await fetch(new URL(path, base), {
    method: "POST",
    headers: { origin: base.origin, ...(cookie ? { cookie } : {}), ...(json ? { "content-type": "application/json" } : {}), ...headers },
    body: json ? JSON.stringify(body) : body,
  });
  const set = resp.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
  const data = await resp.json().catch(() => ({}));
  return { status: resp.status, data };
}
const must = (step, r, ok = [200]) => {
  if (!ok.includes(r.status)) {
    console.error(`${step} failed: HTTP ${r.status} ${r.data?.error ?? ""}`);
    process.exit(1);
  }
  return r;
};

const RESUME = `Ada Byron
San Diego, CA | ada.byron.test@example.com | (619) 555-0123 | linkedin.com/in/ada-byron-test

Finance systems analyst with five years of experience running ERP and billing systems for
SaaS finance teams: NetSuite administration, order-to-cash design, integrations and reporting.

EXPERIENCE

Analytical Engines, San Diego, CA
Senior Business Systems Analyst, Finance                                July 2025 - Present
- Own NetSuite for a 40-person finance team: roles, workflows, saved searches and SuiteFlow
  approvals across order-to-cash and procure-to-pay.
- Redesigned the quote-to-invoice handoff between Salesforce and NetSuite, cutting invoice
  errors from 6% to under 1% and days sales outstanding by 9 days.
- Built a Coupa to NetSuite purchase order sync with Workato, removing 30 hours a month of
  manual entry for accounts payable.
- Wrote requirements and test plans for a Zuora billing rollout covering 1,200 subscriptions.

Difference Labs, Los Angeles, CA
Business Systems Analyst                                              June 2022 - June 2025
- Administered NetSuite and Expensify for a Series C company through two audits with no
  control findings in the systems area.
- Automated month-end accrual reports in SQL and Looker, shortening the close from 8 to 5 days.
- Led user acceptance testing for an ASC 606 revenue recognition module with the controller.
- Trained 25 finance and sales operations users and wrote the team's process documentation.

Jacquard Analytics, Irvine, CA
Financial Analyst                                                     July 2021 - May 2022
- Built the monthly revenue and bookings dashboards in Tableau from Salesforce and billing data.
- Reconciled subscription billing against the general ledger and cleared a 14-month backlog.

EDUCATION
University of California, San Diego - M.S. Business Analytics, 2021
University of Mumbai - B.Com. Accounting and Finance, 2019

SKILLS
NetSuite (administrator), Salesforce, Zuora, Coupa, Workato, SQL, Looker, Tableau, Excel,
order-to-cash, procure-to-pay, revenue recognition (ASC 606), SOX controls, UAT, requirements
`;

async function resumePdf() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([612, 792]);
  let y = 750;
  for (const line of RESUME.split("\n")) {
    page.drawText(line, { x: 40, y, size: 9.5, font });
    y -= 13;
  }
  return new Blob([await pdf.save()], { type: "application/pdf" });
}

const application = {
  contact: {
    firstName: "Ada", lastName: "Byron", preferredFirstName: "Ada", email: user.email, phone: "6195550123",
    addressLine1: "1 Main St", addressLine2: "", city: "San Diego", state: "CA", postalCode: "92101", country: "United States",
  },
  links: { linkedin: "https://www.linkedin.com/in/ada-byron-test", website: "", github: "" },
  workAuth: { authorizedUS: "yes", visaStatus: "F-1 STEM OPT", sponsorshipNow: "no", sponsorshipFuture: "yes", details: "" },
  preferences: { relocate: "yes", relocationNotes: "", workModes: ["Remote", "Hybrid", "On-site"], salaryExpectation: "120000", earliestStart: "Two weeks", noticePeriod: "Two weeks" },
  background: {
    currentEmployer: "Analytical Engines", currentTitle: "Senior Business Systems Analyst, Finance", yearsExperience: "5",
    education: [{ school: "University of California, San Diego", degree: "Master's", field: "Business Analytics", startYear: "2020", endYear: "2021" }],
    formerEmployers: "Difference Labs, Jacquard Analytics", currentStart: "July 2025",
    about: "I like untangling messy finance processes and turning them into systems people trust. I work closely with accountants and write things down.",
  },
  standard: { heardAbout: "Company careers page", over18: "yes", backgroundCheck: "yes", nonCompete: "no", relativesAtCompany: "no" },
  eeo: { gender: "Male", hispanicLatino: "No", race: "Asian", veteran: "I am not a protected veteran", disability: "No, I do not have a disability" },
  documents: { tailorResume: true, coverLetter: true },
};
const search = {
  fullName: "Ada Byron", yearsExperience: 5,
  targetTitles: ["Business Systems Analyst", "Finance Systems Analyst", "NetSuite Administrator", "Systems Analyst"],
  coreSkills: ["NetSuite", "Order to Cash", "SQL", "Salesforce", "ERP"],
  secondarySkills: ["Zuora", "Coupa", "Workato", "Looker", "Tableau", "Revenue Recognition"],
  needsSponsorship: false, usOnly: true, preferredLocations: [], remoteOk: true, maxPostedDays: 30, minScore: 45, salaryMin: 0, salaryMax: 0,
};

const signup = must("Sign up", await post("/api/auth/signup", { ...user, inviteCode: process.env.INVITE_CODE?.trim() || "local" }), [200, 409]);
must("Sign in", await post("/api/auth/login", user));
if (!cookie) {
  console.error("Sign in returned no session cookie.");
  process.exit(1);
}
const form = new FormData();
form.append("resume", await resumePdf(), "Ada_Byron_Resume.pdf");
must("Resume upload", await post("/api/resume", form));
const settings = must("Settings", await post("/api/settings", { search, application }));
must("AI reviews", await post("/api/ai-consent", { enabled: true }));
must("Auto-apply", await post("/api/apply/settings", { enabled: true, dailyLimit: 10, minVerdict: "good" }));
must("Sign out", await post("/api/auth/logout", {}), [200, 204]);

console.log(
  `${signup.status === 409 ? "Refreshed" : "Created"} test user ${user.email} on ${base.origin}.`,
  settings.data.missing?.length ? `Settings still missing: ${settings.data.missing.join(", ")}.` : "Settings complete.",
  settings.data.searchReady ? "Search profile saved." : "Search profile not ready.",
);
