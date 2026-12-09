import { DECLINE, questionKey, type ApplicationProfile, type YesNo } from "./application-profile";

export interface FormQuestion {
  label: string;
  /** Choices for a select or radio question; empty for free text. */
  options: string[];
}

type Rule = [RegExp, (p: ApplicationProfile) => string | YesNo];

const yn = (v: YesNo) => v;

function eitherSponsorship(p: ApplicationProfile): YesNo {
  const { sponsorshipNow: now, sponsorshipFuture: future } = p.workAuth;
  if (now === "yes" || future === "yes") return "yes";
  return now === "no" && future === "no" ? "no" : "";
}

// Order matters: the first matching rule answers, so specific wordings come before general ones.
const RULES: Rule[] = [
  [/preferred (first )?name/i, (p) => p.contact.preferredFirstName || p.contact.firstName],
  [/first name|given name/i, (p) => p.contact.firstName],
  [/last name|family name|surname/i, (p) => p.contact.lastName],
  [/^(full )?name$|full name|legal name/i, (p) => `${p.contact.firstName} ${p.contact.lastName}`.trim()],
  [/e-?mail/i, (p) => p.contact.email],
  [/phone|mobile/i, (p) => p.contact.phone],
  [/linkedin/i, (p) => p.links.linkedin],
  [/github/i, (p) => p.links.github],
  [/website|portfolio|personal (site|url)/i, (p) => p.links.website],
  [/^(?!.*\bnow\b)(?!.*current).*future.*sponsor|^(?!.*\bnow\b)(?!.*current).*sponsor.*future/i, (p) => yn(p.workAuth.sponsorshipFuture)],
  [/^(?!.*future)(?=.*(\bnow\b|current)).*sponsor/i, (p) => yn(p.workAuth.sponsorshipNow)],
  [/sponsor/i, (p) => eitherSponsorship(p)],
  [/(legally )?(authori[sz]ed|eligible|permitted) to work/i, (p) => yn(p.workAuth.authorizedUS)],
  [/visa|immigration|work (authori[sz]ation )?status|citizenship/i, (p) => p.workAuth.visaStatus],
  [/relocat/i, (p) => yn(p.preferences.relocate)],
  [/salary|compensation|pay expectation/i, (p) => p.preferences.salaryExpectation],
  [/notice period/i, (p) => p.preferences.noticePeriod],
  [/start date|available to start|earliest.*start|when can you start/i, (p) => p.preferences.earliestStart],
  [/current (employer|company)/i, (p) => p.background.currentEmployer],
  [/current (job )?title|current (role|position)/i, (p) => p.background.currentTitle],
  [/years of (relevant |professional )?experience/i, (p) => p.background.yearsExperience],
  [/how did you (hear|find|learn)|referral source|source of application/i, (p) => p.standard.heardAbout],
  [/18 years|at least 18|over 18|legal age/i, (p) => yn(p.standard.over18)],
  [/background check|background screening/i, (p) => yn(p.standard.backgroundCheck)],
  [/non-?compete|restrictive covenant/i, (p) => yn(p.standard.nonCompete)],
  [/relative|family member.*(work|employ)/i, (p) => yn(p.standard.relativesAtCompany)],
  [/hispanic|latin[oax]/i, (p) => p.eeo.hispanicLatino],
  [/\brace\b|ethnicity/i, (p) => p.eeo.race],
  [/gender|\bsex\b/i, (p) => p.eeo.gender],
  [/veteran/i, (p) => p.eeo.veteran],
  [/disabilit/i, (p) => p.eeo.disability],
  [/^city$|current city/i, (p) => p.contact.city],
  [/^state$|state\/province|province/i, (p) => p.contact.state],
  [/zip|postal/i, (p) => p.contact.postalCode],
  [/^country$|country of residence/i, (p) => p.contact.country],
  [/address/i, (p) => [p.contact.addressLine1, p.contact.addressLine2].filter(Boolean).join(", ")],
  [/^location$|where are you (located|based)|current location/i, (p) => [p.contact.city, p.contact.state].filter(Boolean).join(", ")],
];

const DECLINE_WORDS = /decline|don.?t wish|prefer not|not to (say|answer|disclose)|choose not/i;

/** Picks the option that says the same thing as the profile's answer, or null when none does. */
export function chooseOption(answer: string, options: string[]): string | null {
  const a = answer.trim().toLowerCase();
  if (!a) return null;
  const exact = options.find((o) => o.trim().toLowerCase() === a);
  if (exact) return exact;
  if (a === "yes" || a === "no") return options.find((o) => new RegExp(`^${a}\\b`, "i").test(o.trim())) ?? null;
  if (answer === DECLINE) return options.find((o) => DECLINE_WORDS.test(o)) ?? null;
  const contained = options.filter((o) => o.toLowerCase().includes(a) || a.includes(o.trim().toLowerCase()));
  return contained.length === 1 ? contained[0] : null;
}

/**
 * Answers one form question from the profile, then from the user's own saved answers.
 * Returns null when neither covers it; auto-apply then skips the job rather than guess.
 */
export function resolveAnswer(
  question: FormQuestion,
  profile: ApplicationProfile,
  savedAnswers: Map<string, string> = new Map(),
): string | null {
  const label = question.label.replace(/\s+/g, " ").trim();
  let answer: string | null = null;
  for (const [pattern, read] of RULES) {
    if (pattern.test(label)) {
      answer = read(profile) || null;
      break;
    }
  }
  answer ??= savedAnswers.get(questionKey(label)) ?? null;
  if (answer === null) return null;
  return question.options.length > 0 ? chooseOption(answer, question.options) : answer;
}
