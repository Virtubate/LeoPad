const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const PROFILE_URL = /(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com|github\.com)\/[^\s|,;)]+/gi;
const STREET = /\b\d{1,6}\s+(?:[A-Z][a-z]+\s){1,4}(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Ct|Court|Way|Pl|Place)\b\.?(?:,?\s*(?:Apt|Unit|Suite|#)\s*\w+)?/g;

/** Removes contact details from resume text before it is sent to an outside AI service. */
export function redactContact(text: string): string {
  return text
    .replace(EMAIL, "[email]")
    .replace(PROFILE_URL, "[profile link]")
    .replace(PHONE, "[phone]")
    .replace(STREET, "[street address]");
}

/** The phone, email and profile links in a resume, for a header built locally instead of by the model. */
export function contactLine(text: string): string {
  const first = (re: RegExp) => text.match(new RegExp(re.source, re.flags.replace("g", "")))?.[0]?.trim() ?? "";
  return [first(PHONE), first(EMAIL), ...(text.match(PROFILE_URL) ?? []).slice(0, 2)].filter(Boolean).join(" | ");
}
