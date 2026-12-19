import { isEmployerLimit } from "./forms/ashby";
import { EMPLOYER_LIMIT } from "./forms/types";

/**
 * The most applications auto-apply sends one person to one company, and over how long. Fixed: nobody
 * sets it. Employers that limit applications turn the next one down (Ramp takes 2 in 60 days), and a
 * refusal costs a browser run and a tailored resume, so auto-apply stops here and sends the best fits.
 * "Apply now" on a single job is the person's own choice and is not counted against it.
 */
export const COMPANY_CAP = { count: 2, days: 60 } as const;

/** How far back an employer's refusal and the applications before it are read. */
export const COMPANY_MEMORY_DAYS = 365;

const DAY_MS = 86_400_000;
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };

/** The number and the period an employer gave for its limit ("a total of 2 over a span of 60 days"), as far as it gave them. */
export function statedLimit(said: string): { count?: number; days?: number } {
  const amount = said.match(/\b(?:total of|maximum of|max of|up to|no more than|limit of)\s+(\d{1,2}|one|two|three|four|five)\b/i)?.[1].toLowerCase();
  const count = amount ? WORDS[amount] ?? Number(amount) : undefined;
  const period = said.match(/\b(\d{1,3})[\s-]*(day|week|month)s?\b/i);
  const days = period ? Number(period[1]) * (/^d/i.test(period[2]) ? 1 : /^w/i.test(period[2]) ? 7 : 30) : undefined;
  const limit: { count?: number; days?: number } = {};
  if (count !== undefined && count >= 1 && count <= 10) limit.count = count;
  // A period outside two weeks to a year is some other number in the message, not the limit's.
  if (days !== undefined && days >= 14 && days <= COMPANY_MEMORY_DAYS) limit.days = days;
  return limit;
}

/**
 * Reads a saved attempt's reason. When it is an employer turning the person down over its limit on
 * applications, gives the employer's words and the reason to show; null for anything else. An
 * attempt saved before the employer's wording was known as a limit is a plain failure with those
 * words in it, so the words are tested again here (`isEmployerLimit`).
 */
export function limitRefusal(company: string, reason: string | null): { said: string; reason: string } | null {
  if (!reason) return null;
  // Everything between the first opening quote and the last closing one: the employer's words may hold quotes and line breaks.
  const said = reason.match(/: "([\s\S]*)"/)?.[1].trim() ?? "";
  if (reason.startsWith(EMPLOYER_LIMIT)) return { said, reason };
  return said && isEmployerLimit(said) ? { said, reason: `${EMPLOYER_LIMIT} ${company} said: "${said}"` } : null;
}

/** What is on record between a person and a company. */
export interface CompanyRecord {
  /** When each application to the company went out, within `COMPANY_MEMORY_DAYS`. */
  sent: Date[];
  /** The employer's latest refusal over its own limit. */
  refusal: { at: Date; said: string; reason: string } | null;
}

export interface CompanyRoom {
  /** How many more applications auto-apply may send the company now. */
  room: number;
  /** The most it sends the company in a period: `COMPANY_CAP.count`, or fewer once the employer's own limit proved lower. */
  cap: number;
  /** The period the applications are counted over: `COMPANY_CAP.days`, or the employer's own when it gave one. */
  days: number;
  /** How many went out in that period. */
  sent: number;
  /** When there is room again; null when there is room now. */
  opensAt: Date | null;
  /** The reason to show while the employer's refusal holds all of its jobs; null otherwise. */
  refused: string | null;
}

/**
 * How much room a company has. Without a refusal: `COMPANY_CAP`. After one, the employer's limit is
 * what it said, or else what it had taken when it refused, and its jobs wait a full period from the refusal.
 */
export function companyRoom(record: CompanyRecord, now = new Date()): CompanyRoom {
  const stated = record.refusal ? statedLimit(record.refusal.said) : {};
  const days = stated.days ?? COMPANY_CAP.days;
  const within = (at: Date, end: Date) => at.getTime() <= end.getTime() && at.getTime() > end.getTime() - days * DAY_MS;
  const taken = record.refusal ? record.sent.filter((at) => within(at, record.refusal!.at)).length : 0;
  const cap = record.refusal ? Math.min(COMPANY_CAP.count, stated.count ?? Math.max(1, taken)) : COMPANY_CAP.count;
  const recent = record.sent.filter((at) => within(at, now)).sort((a, b) => a.getTime() - b.getTime());
  const refusedUntil = record.refusal ? new Date(record.refusal.at.getTime() + days * DAY_MS) : null;
  const refused = refusedUntil !== null && refusedUntil > now;
  // Room comes back when enough of the period's applications are older than the period.
  const fullUntil = recent.length >= cap ? new Date(recent[recent.length - cap].getTime() + days * DAY_MS) : null;
  const opensAt = [refused ? refusedUntil : null, fullUntil].reduce<Date | null>((latest, at) => (at && (!latest || at > latest) ? at : latest), null);
  return {
    room: refused ? 0 : Math.max(0, cap - recent.length),
    cap,
    days,
    sent: recent.length,
    opensAt,
    refused: refused ? record.refusal!.reason : null,
  };
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Why a job waits on its company's limit, for the Backlog. `ahead`: better fits at the company that take the room there is. */
export function companyWait(company: string, room: CompanyRoom, ahead: number): string {
  if (room.refused) return `${company} said you've reached its limit on applications, so auto-apply leaves its jobs alone until that limit resets.`;
  const rule = room.cap < COMPANY_CAP.count
    ? `${company} turned down more than ${count(room.cap, "application")} before, so auto-apply sends it ${room.cap} every ${room.days} days.`
    : `Auto-apply sends one company ${count(room.cap, "application")} every ${room.days} days, best fits first.`;
  const why = room.room === 0
    ? `${count(room.sent, "application")} went to ${company} in the last ${room.days} days.`
    : `${count(ahead, "better fit")} at ${company} ${ahead === 1 ? "is" : "are"} ahead of this one.`;
  return `${rule} ${why} Apply now sends this one anyway.`;
}
