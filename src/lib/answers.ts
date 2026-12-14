import { DECLINE, generalizeLabel, questionKey, type ApplicationProfile, type YesNo } from "./application-profile";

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
  [/start date(?! (month|year))|available to start|earliest.*start|when can you start/i, (p) => p.preferences.earliestStart],
  [/current (employer|company)|most recent (employer|company)|most recently worked/i, (p) => p.background.currentEmployer],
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

/** Voluntary self-identification questions: never worth holding an application for. */
export const VOLUNTARY = /gender|\bsex\b|pronoun|\brace\b|ethnic|hispanic|latin[oax]|veteran|disabilit|sexual orientation|transgender|lgbt/i;

/** Other ways forms word the same choice ("Male" is "Man" on some forms). */
const SAME_AS: Record<string, RegExp> = {
  male: /^(male|man|men|cis(gender)? (male|man))\b/i,
  female: /^(female|woman|women|cis(gender)? (female|woman))\b/i,
  "non-binary": /non[- ]?binary|gender ?queer|gender non/i,
};

/** Wording that makes a plain Yes/No question a terms, policy or notice acknowledgment. */
const AGREEMENT_LABEL =
  /agreement|\bagree\b|\bterms\b|privacy|arbitrat|\bpolicy\b|acknowledg|\bconsent\b|\bi understand\b|\bi have read\b|please read|\bi (hereby )?certify\b|\battest\b/i;
/** A choice whose own text accepts something, such as "I agree to the terms" or "Confirmed". */
const ACCEPTING_OPTION =
  /^(i (hereby )?(agree|accept|acknowledge|understand|confirm|consent|certify|attest|have read|will read)|confirmed?\b|agreed?\b|accept(ed)?\b|acknowledged\b|understood\b)/i;
const NEGATIVE = /\b(not|don.?t|disagree|decline|refuse|won.?t)\b|^no\b/i;

/** The option that accepts a required agreement or acknowledgment, or null when the question isn't one. */
export function acceptOption(label: string, options: string[]): string | null {
  if (!options.length || /notice period/i.test(label)) return null;
  const accepting = options.filter((o) => ACCEPTING_OPTION.test(o.trim()) && !NEGATIVE.test(o));
  if (accepting.length === 1 && (options.length === 1 || AGREEMENT_LABEL.test(label))) return accepting[0];
  if (!AGREEMENT_LABEL.test(label)) return null;
  const yes = options.filter((o) => /^yes\b/i.test(o.trim()) && !NEGATIVE.test(o));
  return yes.length === 1 ? yes[0] : null;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "July 2025", "Jul 2025", "07/2025" or "2025-07" as a month name and year, or null. */
export function parseMonthYear(text: string): { month: string; year: string } | null {
  const s = text.trim();
  const named = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+((?:19|20)\d{2})\b/i);
  if (named) {
    const month = MONTHS.find((m) => m.toLowerCase().startsWith(named[1].toLowerCase()));
    return month ? { month, year: named[2] } : null;
  }
  const monthFirst = s.match(/^(\d{1,2})[/-]((?:19|20)\d{2})$/);
  const yearFirst = s.match(/^((?:19|20)\d{2})-(\d{1,2})$/);
  const [m, year] = monthFirst ? [monthFirst[1], monthFirst[2]] : yearFirst ? [yearFirst[2], yearFirst[1]] : [null, null];
  const month = m ? MONTHS[Number(m) - 1] : undefined;
  return month && year ? { month, year } : null;
}

/** When the current job began, from the first "<Month Year> to/– Present" range in the resume. */
export function currentRoleStart(resumeText: string): { month: string; year: string } | null {
  const range = resumeText.match(
    /\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?,?\s+(?:19|20)\d{2})\s*(?:to|-|–|—)\s*(?:present|current|now)\b/i,
  );
  return range ? parseMonthYear(range[1]) : null;
}

/** The form's degree choice for a degree as the user wrote it ("MBA", "MS", "B.Tech"). */
export function degreeOption(degree: string, options: string[]): string | null {
  const d = degree.trim().toLowerCase().replace(/\./g, "");
  const find = (re: RegExp) => options.find((o) => re.test(o)) ?? null;
  if (/\bmba\b|business administration/.test(d)) return find(/business administration|m\.?b\.?a/i) ?? find(/^master/i);
  if (/^(ms|ma|msc|meng|mtech|mca|mfa|master)/.test(d)) return find(/^master'?s/i) ?? find(/^master/i);
  if (/^(bs|ba|bsc|btech|be|beng|bca|bachelor)/.test(d)) return find(/^bachelor/i);
  if (/^(phd|doctor)/.test(d)) return find(/ph\.?d|doctor of philosophy/i);
  if (/^associate/.test(d)) return find(/^associate/i);
  return chooseOption(degree, options);
}

const significantWords = (s: string) =>
  s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2 && !["and", "the", "of", "for"].includes(w)).map((w) => w.replace(/s$/, ""));

/**
 * The discipline choice for a field of study: exact, then one containing every word of it, then
 * "Business Administration" for an MBA, then "Other". One shared word isn't enough
 * ("Management Sciences" is not "Computer Science").
 */
export function disciplineOption(field: string, options: string[], degree = ""): string | null {
  const f = field.trim().toLowerCase();
  if (!f) return null;
  const exact = options.find((o) => o.toLowerCase() === f) ?? options.find((o) => o.toLowerCase().startsWith(f) || f.startsWith(o.toLowerCase()));
  if (exact) return exact;
  const words = significantWords(f);
  const covering = options.filter((o) => words.length > 0 && words.every((w) => o.toLowerCase().includes(w)));
  if (covering.length) return covering.sort((a, b) => a.length - b.length)[0];
  if (/\bm\.?b\.?a\b|business administration/i.test(degree)) {
    const business = options.find((o) => /^business administration$/i.test(o)) ?? options.find((o) => /^business$/i.test(o));
    if (business) return business;
  }
  return options.find((o) => /^other$/i.test(o.trim())) ?? null;
}

/** The school choice closest to the name the user wrote ("UC Riverside" is "University of California - Riverside"). */
export function schoolOption(school: string, options: string[]): string | null {
  const expanded = school.replace(/^uc\s+/i, "University of California ").replace(/^cal state\s+/i, "California State University ");
  const exact = options.find((o) => o.toLowerCase() === school.toLowerCase() || o.toLowerCase() === expanded.toLowerCase());
  if (exact) return exact;
  const words = significantWords(expanded);
  const covering = options.filter((o) => words.length > 0 && words.every((w) => significantWords(o).includes(w)));
  return covering.length === 1 ? covering[0] : (covering.sort((a, b) => a.length - b.length)[0] ?? null);
}

/** What to type into a school search that only matches from the start of a name. */
export function schoolQueries(school: string): string[] {
  const uc = school.match(/^uc\s+(.+)$/i);
  const csu = school.match(/^cal state\s+(.+)$/i);
  return [school, ...(uc ? ["University of California"] : []), ...(csu ? ["California State University"] : []), school.split(/\s+/)[0]]
    .filter((q, i, all) => q.length > 1 && all.indexOf(q) === i);
}

function wantsOffice(p: ApplicationProfile): YesNo {
  const modes = p.preferences.workModes;
  if (!modes.length) return "";
  return modes.includes("On-site") || modes.includes("Hybrid") ? "yes" : "no";
}

function formerlyAt(p: ApplicationProfile, company: string | undefined): YesNo {
  if (!company) return "";
  const name = company.trim().toLowerCase();
  const former = p.background.formerEmployers.toLowerCase().split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
  return former.some((f) => f === name || f.startsWith(`${name} `) || name.startsWith(`${f} `)) ? "yes" : "no";
}

/** Picks the option that says the same thing as the profile's answer, or null when none does. */
export function chooseOption(answer: string, options: string[]): string | null {
  const a = answer.trim().toLowerCase();
  if (!a) return null;
  const exact = options.find((o) => o.trim().toLowerCase() === a);
  if (exact) return exact;
  const same = SAME_AS[a] && options.find((o) => SAME_AS[a].test(o.trim()));
  if (same) return same;
  if (a === "yes" || a === "no") return options.find((o) => new RegExp(`^${a}\\b`, "i").test(o.trim())) ?? null;
  if (answer === DECLINE) return options.find((o) => DECLINE_WORDS.test(o)) ?? null;
  const contained = options.filter((o) => o.toLowerCase().includes(a) || a.includes(o.trim().toLowerCase()));
  return contained.length === 1 ? contained[0] : null;
}

const FILLER = new Set(["to", "of", "in", "at", "for", "with", "and", "or", "this", "that", "be", "we", "our", "have", "has", "will", "would", "any", "if", "currently", "company"]);
const NEGATION = /\b(not|no|never|without)\b/;

/**
 * The saved answer to a question worded almost the same way ("Are you legally authorized to work in
 * the United States?" and "Are you authorized to work in the United States?"). Conservative: most of
 * the meaningful words must match, and a "not" on one side only rules a match out.
 */
export function similarSaved(key: string, savedAnswers: Map<string, string>): string | null {
  const words = (k: string) => new Set(k.split(" ").filter((w) => w && !FILLER.has(w)));
  const mine = words(key);
  if (mine.size < 3) return null;
  let best: { score: number; answer: string } | null = null;
  for (const [other, answer] of savedAnswers) {
    if (NEGATION.test(key) !== NEGATION.test(other)) continue;
    const theirs = words(other);
    if (theirs.size < 3) continue;
    const shared = [...mine].filter((w) => theirs.has(w)).length;
    const score = shared / new Set([...mine, ...theirs]).size;
    if (score >= 0.8 && (!best || score > best.score)) best = { score, answer };
  }
  return best?.answer ?? null;
}

/**
 * Answers one form question from the profile, then from the user's own saved answers.
 * Returns null when neither covers it; auto-apply then skips the job rather than guess.
 */
export function resolveAnswer(
  question: FormQuestion,
  profile: ApplicationProfile,
  savedAnswers: Map<string, string> = new Map(),
  company?: string,
): string | null {
  const label = question.label.replace(/\s+/g, " ").trim();
  let answer: string | null = null;
  const general = generalizeLabel(label, company);
  if (general !== label && /(previously|ever|formerly|before).{0,40}(employed|worked)|(employed|worked).{0,40}(previously|before|in the past)/i.test(label)) {
    answer = formerlyAt(profile, company);
  } else if (/in[- ]person|in (the |our |one of our )?office|on-?site|hybrid/i.test(label) && question.options.length) {
    answer = wantsOffice(profile) || null;
  } else {
    for (const [pattern, read] of RULES) {
      if (pattern.test(label)) {
        answer = read(profile) || null;
        break;
      }
    }
  }
  if (answer === null) {
    const accepted = acceptOption(label, question.options);
    if (accepted) return accepted;
  }
  const saved = savedAnswers.get(questionKey(general)) ?? savedAnswers.get(questionKey(label)) ?? similarSaved(questionKey(general), savedAnswers);
  // A profile answer that fits none of the form's choices gives way to the user's answer for this exact question.
  for (const candidate of [answer, saved]) {
    if (candidate === null) continue;
    const fitted = question.options.length > 0 ? chooseOption(candidate, question.options) : candidate;
    if (fitted !== null) return fitted;
  }
  if (VOLUNTARY.test(label)) {
    return question.options.length ? (question.options.find((o) => DECLINE_WORDS.test(o)) ?? null) : "Prefer not to say";
  }
  return null;
}
