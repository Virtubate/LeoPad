import { containsTerm, normalize } from "@/lib/core/text";

// Skills LeoPad can recognize in a resume. Core skills weigh double when scoring, so the
// list leans toward what analyst, product and operations roles ask for.
const SKILL_LIBRARY: { skill: string; core?: boolean }[] = [
  { skill: "SQL", core: true }, { skill: "Python", core: true }, { skill: "Excel", core: true },
  { skill: "Tableau", core: true }, { skill: "Power BI", core: true }, { skill: "Looker", core: true },
  { skill: "Snowflake", core: true }, { skill: "dbt", core: true }, { skill: "data modeling", core: true },
  { skill: "dashboards", core: true }, { skill: "requirements", core: true },
  { skill: "business requirements", core: true }, { skill: "stakeholders", core: true },
  { skill: "process improvement", core: true }, { skill: "process mapping", core: true },
  { skill: "workflows", core: true }, { skill: "automation", core: true }, { skill: "ERP", core: true },
  { skill: "finance systems", core: true }, { skill: "UAT", core: true }, { skill: "internal tools", core: true },
  { skill: "product roadmap", core: true }, { skill: "user stories", core: true }, { skill: "backlog", core: true },
  { skill: "A/B testing", core: true }, { skill: "product analytics", core: true }, { skill: "LLM", core: true },
  { skill: "AI agents", core: true }, { skill: "Salesforce", core: true }, { skill: "NetSuite", core: true },
  { skill: "SAP", core: true }, { skill: "Workday", core: true },
  { skill: "R" }, { skill: "Qlik" }, { skill: "Looker Studio" }, { skill: "BigQuery" }, { skill: "Redshift" },
  { skill: "Databricks" }, { skill: "Airflow" }, { skill: "ETL" }, { skill: "APIs" }, { skill: "integrations" },
  { skill: "Jira" }, { skill: "Confluence" }, { skill: "Agile" }, { skill: "Scrum" }, { skill: "Kanban" },
  { skill: "product owner" }, { skill: "product management" }, { skill: "go-to-market" },
  { skill: "Amplitude" }, { skill: "Mixpanel" }, { skill: "Google Analytics" }, { skill: "Figma" },
  { skill: "order to cash" }, { skill: "procure to pay" }, { skill: "record to report" },
  { skill: "month end close" }, { skill: "reconciliation" }, { skill: "accounts payable" },
  { skill: "accounts receivable" }, { skill: "invoicing" }, { skill: "FP&A" }, { skill: "budget" },
  { skill: "forecasting" }, { skill: "SOX" }, { skill: "Coupa" }, { skill: "Concur" }, { skill: "Infor" },
  { skill: "Oracle" }, { skill: "XML" }, { skill: "EDI" }, { skill: "HubSpot" }, { skill: "Zendesk" },
  { skill: "n8n" }, { skill: "Zapier" }, { skill: "Copilot" }, { skill: "prompt engineering" },
  { skill: "generative AI" }, { skill: "machine learning" }, { skill: "statistics" },
  { skill: "Azure DevOps" }, { skill: "functional specifications" }, { skill: "data migration" },
  { skill: "reporting" }, { skill: "business intelligence" }, { skill: "cross-functional" },
  { skill: "change management" }, { skill: "project management" }, { skill: "vendor management" },
  { skill: "supply chain" }, { skill: "logistics" }, { skill: "operations" }, { skill: "customer success" },
  { skill: "JavaScript" }, { skill: "React" }, { skill: "Node.js" }, { skill: "AWS" }, { skill: "Azure" },
  { skill: "GCP" },
];

export interface ResumeSuggestions {
  fullName: string;
  coreSkills: string[];
  secondarySkills: string[];
  contact: ResumeContact;
}

export interface ResumeContact {
  email: string;
  phone: string;
  linkedin: string;
  github: string;
  website: string;
  /** Home city, state and ZIP from the header, each empty when the resume doesn't show it. */
  city: string;
  state: string;
  postalCode: string;
}

const STATE_CODES = "AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY";
const HOME = new RegExp(`([A-Z][A-Za-z.'-]+(?: [A-Z][A-Za-z.'-]+){0,2}),[ ]*(${STATE_CODES})\\b(?:[ ,]+(\\d{5})\\b)?`);

/** "San Diego, CA 92101" from the first lines of a resume, where people put where they live. */
function homeFromResume(text: string): { city: string; state: string; postalCode: string } {
  const m = text.slice(0, 600).match(HOME);
  if (!m) return { city: "", state: "", postalCode: "" };
  const city = m[1] === m[1].toUpperCase() ? titleCase(m[1]) : m[1];
  return { city, state: m[2], postalCode: m[3] ?? "" };
}

/** Contact details from the resume header, so onboarding can fill them in. */
export function contactFromResume(text: string): ResumeContact {
  const head = text.slice(0, 1500);
  const email = head.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0] ?? "";
  const phone = head.match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/)?.[0]?.trim() ?? "";
  const url = (re: RegExp) => {
    const m = head.match(re)?.[0];
    return m ? (m.startsWith("http") ? m : `https://${m}`).replace(/[.,;)]+$/, "") : "";
  };
  const linkedin = url(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[\w%-]+\/?/i);
  const github = url(/(?:https?:\/\/)?(?:www\.)?github\.com\/[\w-]+/i);
  const emailDomain = email.split("@")[1] ?? "";
  const site = head
    .match(/(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|io|dev|me|net|org|co|ai|app)(?:\/[\w\/-]*)?/gi)
    ?.find((u) => !/linkedin\.|github\./i.test(u) && !u.includes("@") && !emailDomain.endsWith(u.replace(/^https?:\/\/(www\.)?/, "")));
  const website = site ? (site.startsWith("http") ? site : `https://${site}`) : "";
  return { email, phone, linkedin, github, website, ...homeFromResume(text) };
}

export function suggestFromResume(text: string): ResumeSuggestions {
  const haystack = normalize(text);
  const found = SKILL_LIBRARY.filter(({ skill }) =>
    // A one-letter skill like "R" would match almost any resume.
    skill.length > 1 ? containsTerm(haystack, skill) : new RegExp(`(^|[\\s,(])${skill}([\\s,)]|$)`).test(text),
  );
  const firstLine = text.split("\n").map((l) => l.trim()).find((l) => l.length > 2) ?? "";
  const looksLikeName = /^[A-Za-z][A-Za-z .'-]{1,60}$/.test(firstLine) && firstLine.split(/\s+/).length <= 5;
  return {
    fullName: looksLikeName ? titleCase(firstLine) : "",
    coreSkills: found.filter((s) => s.core).map((s) => s.skill),
    secondarySkills: found.filter((s) => !s.core).map((s) => s.skill),
    contact: contactFromResume(text),
  };
}

function titleCase(name: string): string {
  return name.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_, sep: string, c: string) => sep + c.toUpperCase());
}

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;

export async function extractPdfText(data: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  // pdf.js takes over (detaches) the buffer it is given, so it gets a copy; the caller still stores the original.
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const { text } = await extractText(pdf, { mergePages: true });
  return (Array.isArray(text) ? text.join("\n") : text).slice(0, 100_000);
}
