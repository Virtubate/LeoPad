export type EmailCategory = "verification_code" | "confirmation" | "rejection" | "interview" | "assessment" | "offer" | "other";

// Checked in order; the first category whose pattern matches wins.
const CATEGORIES: [EmailCategory, RegExp][] = [
  ["verification_code", /\b(verification|security|confirmation|one[- ]time|access) code\b|\bverify your (email|account)\b|\bpasscode\b/i],
  ["offer", /\boffer (letter|of employment)\b|\bpleased to (extend|offer)\b/i],
  ["rejection", /\b(not (be )?(moving|move) forward|decided to (move forward|pursue|proceed) with other|not selected|no longer (being )?considered|position has been filled|regret to inform|unfortunately)\b/i],
  ["interview", /\b(schedule|scheduling|invite you|invitation) (an |a |for |to )?(an )?(interview|phone screen|call|chat|conversation)\b|\binterview (with|availability|invitation)\b|\bavailability for a (call|chat)\b/i],
  ["assessment", /\b(assessment|coding challenge|take[- ]home|hackerrank|codesignal|codility|online test)\b/i],
  ["confirmation", /\b(thank(s| you) for (applying|your (application|interest))|application (has been )?(received|submitted)|we('ve| have) received your application)\b/i],
];

export function classifyEmail(subject: string, body: string): EmailCategory {
  const text = `${subject}\n${body.slice(0, 5000)}`;
  return CATEGORIES.find(([, pattern]) => pattern.test(text))?.[0] ?? "other";
}

/** The code in a verification email: digits or letters near the word "code". */
export function extractCode(subject: string, body: string): string | null {
  const text = `${subject}\n${body.slice(0, 5000)}`;
  const near = text.match(/code(?:\s+is)?[^A-Za-z0-9]{0,40}?\b([A-Z0-9]{6,8}|\d{4,8})\b/i);
  if (near && /\d/.test(near[1])) return near[1];
  // Greenhouse: "Copy and paste this code into the security code field on your application: 8XkP2qLm"
  const afterColon = text.match(/code\b[^\n]{0,120}?:\s*([A-Za-z0-9]{6,10})\b/i);
  if (afterColon && /\d/.test(afterColon[1])) return afterColon[1];
  const lone = text.match(/^\s*([A-Z0-9]{6,8}|\d{6})\s*$/m);
  return lone && /\d/.test(lone[1]) ? lone[1] : null;
}

export interface KnownApplication {
  jobKey: string;
  company: string;
}

function squash(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** The application an email is about, by the company name in the sender, subject or body. */
export function matchApplication(
  email: { fromAddress: string; fromName: string; subject: string; body: string },
  applications: KnownApplication[],
): string | null {
  const domain = squash(email.fromAddress.split("@")[1]?.split(".").slice(-2, -1)[0] ?? "");
  const header = squash(`${email.fromName} ${email.subject}`);
  const body = squash(email.body.slice(0, 3000));
  const scored = applications
    .map((a) => {
      const name = squash(a.company);
      if (name.length < 3) return { a, score: 0 };
      const score = (domain === name ? 3 : 0) + (header.includes(name) ? 2 : 0) + (body.includes(name) ? 1 : 0);
      return { a, score };
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score);
  return scored[0]?.a.jobKey ?? null;
}
