/** Company websites whose domain isn't simply the name followed by ".com". */
const DOMAINS: Record<string, string> = {
  "bill.com": "bill.com",
  "character.ai": "character.ai",
  crusoe: "crusoe.ai",
  datadog: "datadoghq.com",
  decagon: "decagon.ai",
  elastic: "elastic.co",
  harvey: "harvey.ai",
  baseten: "baseten.co",
  lambda: "lambda.ai",
  linear: "linear.app",
  notion: "notion.so",
  nubank: "nubank.com.br",
  oscar: "hioscar.com",
  outreach: "outreach.io",
  perplexity: "perplexity.ai",
  rho: "rho.co",
  ro: "ro.co",
  runway: "runwayml.com",
  "scale ai": "scale.com",
  sentry: "sentry.io",
  sierra: "sierra.ai",
  toast: "toasttab.com",
};

/** The company's website domain, used to fetch its logo. */
export function companyDomain(name: string): string {
  const key = name.trim().toLowerCase();
  return DOMAINS[key] ?? `${key.replace(/[^a-z0-9]/g, "")}.com`;
}

export function logoUrl(name: string): string {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(companyDomain(name))}&sz=128`;
}
