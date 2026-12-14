import { DECLINE, generalizeLabel, questionKey, type ApplicationProfile, type YesNo } from "@/lib/profile/application-profile";

export interface FormQuestion {
  label: string;
  /** Choices for a select or radio question; empty for free text. */
  options: string[];
}

/** "field" rules hold contact details: they answer a field's label ("LinkedIn URL"), never a question that mentions the word. */
type Rule = [RegExp, (p: ApplicationProfile) => string | YesNo, "field"?];

const yn = (v: YesNo) => v;

function eitherSponsorship(p: ApplicationProfile): YesNo {
  const { sponsorshipNow: now, sponsorshipFuture: future } = p.workAuth;
  if (now === "yes" || future === "yes") return "yes";
  return now === "no" && future === "no" ? "no" : "";
}

/** "Can you work here without sponsorship?" and "Is your right to work unrestricted?": no for anyone who needs sponsorship. */
function worksUnsponsored(p: ApplicationProfile): YesNo {
  const needs = eitherSponsorship(p);
  if (p.workAuth.authorizedUS === "no" || needs === "yes") return "no";
  return p.workAuth.authorizedUS === "yes" && needs === "no" ? "yes" : "";
}

// Order matters: the first matching rule answers, so specific wordings come before general ones.
const RULES: Rule[] = [
  [/preferred (first )?name/i, (p) => p.contact.preferredFirstName || p.contact.firstName, "field"],
  [/first name|given name/i, (p) => p.contact.firstName, "field"],
  [/last name|family name|surname/i, (p) => p.contact.lastName, "field"],
  [/^(full )?name$|full name|legal name/i, (p) => `${p.contact.firstName} ${p.contact.lastName}`.trim(), "field"],
  [/e-?mail/i, (p) => p.contact.email, "field"],
  [/phone|mobile/i, (p) => p.contact.phone, "field"],
  [/linkedin/i, (p) => p.links.linkedin, "field"],
  [/github/i, (p) => p.links.github, "field"],
  [/website|portfolio|personal (site|url)/i, (p) => p.links.website, "field"],
  [/unrestricted (right|authori[sz]ation|permission) to work|without (the need for |needing |requiring |any )?((visa|employer|employment|company|work|immigration) )*sponsor/i, (p) => worksUnsponsored(p)],
  [/^(?!.*\bnow\b)(?!.*current).*future.*sponsor|^(?!.*\bnow\b)(?!.*current).*sponsor.*future/i, (p) => yn(p.workAuth.sponsorshipFuture)],
  [/^(?!.*future)(?=.*(\bnow\b|current)).*sponsor/i, (p) => yn(p.workAuth.sponsorshipNow)],
  [/sponsor/i, (p) => eitherSponsorship(p)],
  [/(authori[sz]ed|eligible|permitted|entitled|allowed) to (legally |lawfully )?work|(legal |lawful )?right to work|eligibility to work/i, (p) => yn(p.workAuth.authorizedUS)],
  [/visa|immigration|work (authori[sz]ation )?status|citizenship/i, (p) => p.workAuth.visaStatus],
  [/relocat/i, (p) => yn(p.preferences.relocate)],
  [/salary|compensation|pay expectation/i, (p) => p.preferences.salaryExpectation],
  [/notice period/i, (p) => p.preferences.noticePeriod],
  [/start date(?! (month|year))|available to start|earliest.*start|when can you start/i, (p) => p.preferences.earliestStart],
  [/current (\(?or most recent\)? )?(employer|company)|most recent (employer|company)|most recently worked/i, (p) => p.background.currentEmployer],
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
  [/zip|postal/i, (p) => p.contact.postalCode, "field"],
  [/^country$|country of residence/i, (p) => p.contact.country],
  [/address/i, (p) => [p.contact.addressLine1, p.contact.addressLine2].filter(Boolean).join(", "), "field"],
  [/^location$|where are you (currently )?(located|based)|current location/i, (p) => [p.contact.city, p.contact.state].filter(Boolean).join(", ")],
];

/**
 * A label that asks something ("Do you have a portfolio separate from LinkedIn?", "Can we text your mobile?")
 * instead of naming a field to fill in.
 */
const ASKS_SOMETHING =
  /^(do|does|did|are|is|have|has|had|can|could|will|would|were|was|may|should|why|how|describe|tell|explain|if)\b|^please (describe|explain|tell|indicate|confirm)\b/i;
const isFieldLabel = (label: string) => label.length <= 70 && !ASKS_SOMETHING.test(label);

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
const STATES_YES_OR_NO = /^(yes|no)\b|^i (am|do|have|will|would)( not)?\b|^i (don.?t|won.?t)\b/i;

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

const wordsOf = (s: string) =>
  s.toLowerCase().replace(/\bwon['’]t\b/g, "will not").replace(/\bcan['’]t\b/g, "can not").replace(/n['’]t\b/g, " not")
    .replace(/[^a-z0-9]+/g, " ").trim().split(" ");

/**
 * A yes or no against two choices written as sentences that differ only by "not" ("I am authorized
 * to work" and "I am not authorized to work"): yes is the plain one, no the negated one.
 */
function mirrored(answer: "yes" | "no", options: string[]): string | null {
  const real = options.filter((o) => !DECLINE_WORDS.test(o));
  if (real.length !== 2) return null;
  const [short, long] = real.map(wordsOf).sort((x, y) => x.length - y.length);
  const extra = long.filter((w) => !short.includes(w));
  if (long.length !== short.length + 1 || extra.length !== 1 || extra[0] !== "not") return null;
  return real.find((o) => wordsOf(o).includes("not") === (answer === "no")) ?? null;
}

/** Picks the option that says the same thing as the profile's answer, or null when none does. */
export function chooseOption(answer: string, options: string[]): string | null {
  const a = answer.trim().toLowerCase();
  if (!a) return null;
  const exact = options.find((o) => o.trim().toLowerCase() === a);
  if (exact) return exact;
  const same = SAME_AS[a] && options.find((o) => SAME_AS[a].test(o.trim()));
  if (same) return same;
  if (a === "yes" || a === "no") {
    // Several choices that start the same way ("Yes, I live there" and "Yes, I would relocate") need the question read, so AI picks.
    const starts = options.filter((o) => new RegExp(`^${a}\\b`, "i").test(o.trim()));
    return starts.length ? (starts.length === 1 ? starts[0] : null) : mirrored(a, options);
  }
  if (answer === DECLINE) return options.find((o) => DECLINE_WORDS.test(o)) ?? null;
  const contained = options.filter((o) => o.toLowerCase().includes(a) || a.includes(o.trim().toLowerCase()));
  if (contained.length === 1) return contained[0];
  // "I am not a protected veteran" is "I am not a veteran" on another form: among the real choices,
  // the only one that says no (or the only one that says yes).
  if (STATES_YES_OR_NO.test(a)) {
    const real = options.filter((o) => !DECLINE_WORDS.test(o));
    const same = real.filter((o) => NEGATIVE.test(o) === NEGATIVE.test(a));
    if (real.length >= 2 && same.length === 1) return same[0];
  }
  return null;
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

interface Candidates {
  label: string;
  /** What the profile says, before fitting it to the form's choices. */
  fromProfile: string | null;
  /** Whether that came from a contact-detail rule. */
  field: boolean;
  /** The user's saved answer to this question or one worded almost the same. */
  saved: string | null;
}

function candidates(question: FormQuestion, profile: ApplicationProfile, savedAnswers: Map<string, string>, company?: string): Candidates {
  const label = question.label.replace(/\s+/g, " ").trim();
  let fromProfile: string | null = null;
  let field = false;
  const general = generalizeLabel(label, company);
  if (general !== label && /(previously|ever|formerly|before).{0,40}(employed|worked)|(employed|worked).{0,40}(previously|before|in the past)|\b(former|past|previous)\b.{0,40}\b(employee|contractor|intern)/i.test(label)) {
    fromProfile = formerlyAt(profile, company);
  } else if (/in[- ]person|in (the |our |one of our )?office|on-?site|hybrid|\bdays?\b.{0,40}\boffice|\boffice.{0,40}\bdays?\b/i.test(label) && question.options.length) {
    fromProfile = wantsOffice(profile) || null;
  } else {
    for (const [pattern, read, kind] of RULES) {
      if (!pattern.test(label) || (kind === "field" && !isFieldLabel(label))) continue;
      fromProfile = read(profile) || null;
      field = kind === "field";
      break;
    }
  }
  const saved = savedAnswers.get(questionKey(general)) ?? savedAnswers.get(questionKey(label)) ?? similarSaved(questionKey(general), savedAnswers);
  return { label, fromProfile, field, saved };
}

/**
 * Answers one form question from the profile, then from the user's own saved answers, without AI.
 * Voluntary self-identification questions fall back to declining. Returns null when nothing covers it.
 */
export function resolveAnswer(
  question: FormQuestion,
  profile: ApplicationProfile,
  savedAnswers: Map<string, string> = new Map(),
  company?: string,
): string | null {
  const { label, fromProfile, saved } = candidates(question, profile, savedAnswers, company);
  if (fromProfile === null) {
    const accepted = acceptOption(label, question.options);
    if (accepted) return accepted;
  }
  // A profile answer that fits none of the form's choices gives way to the user's answer for this exact question.
  for (const candidate of [fromProfile, saved]) {
    if (candidate === null) continue;
    const fitted = question.options.length > 0 ? chooseOption(candidate, question.options) : candidate;
    if (fitted !== null) return fitted;
  }
  if (VOLUNTARY.test(label)) {
    return question.options.length ? (question.options.find((o) => DECLINE_WORDS.test(o)) ?? null) : "Prefer not to say";
  }
  return null;
}

/**
 * What the candidate has already said on this subject when it fits none of the form's choices
 * ("F-1 OPT" against "Visa holder"), so the AI can pick the choice that means the same. Never
 * contact details or self-identification answers.
 */
export function knownAnswer(
  question: FormQuestion,
  profile: ApplicationProfile,
  savedAnswers: Map<string, string> = new Map(),
  company?: string,
): string | null {
  const { label, fromProfile, field, saved } = candidates(question, profile, savedAnswers, company);
  if (VOLUNTARY.test(label)) return null;
  return (field ? null : fromProfile) ?? saved;
}
