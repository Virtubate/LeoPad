import type { Sponsorship } from "@/lib/core/types";

const NEGATIVE = [
  /(unable|not able|cannot|can ?not|will not|won'?t|do(es)? not|are not able to|is not able to) (to )?(offer |provide |support |consider )?(visa |immigration |employment )?sponsor/i,
  /no (visa |immigration )?sponsorship/i,
  /not (be )?eligible for (visa |immigration |employment )?sponsorship/i,
  /sponsorship (is )?not (available|offered|provided)/i,
  /without (the )?(need for |requiring )?(current or future )?(visa |employer |immigration )?sponsorship/i,
  /must be (a )?(u\.?s\.? citizen|united states citizen)/i,
  /(active|current) (secret|top secret|ts\/sci) (security )?clearance/i,
];

const POSITIVE = [
  /(visa|h-?1b|immigration) sponsorship (is )?(available|offered|provided)/i,
  /(we|will) (can )?(offer|provide|support) (visa |h-?1b |immigration )?sponsorship/i,
  /open to sponsor/i,
  /(is|are) eligible for (visa |h-?1b |immigration )?sponsorship/i,
  /(we|will) sponsor (visas|h-?1b)/i,
  /\bwe (do |can |will )?sponsor\b/i,
  /take over (the )?(visa |h-?1b |employment )?(visa )?sponsorship/i,
  /h-?1b transfers? (are |is )?(welcome|supported|accepted)/i,
];

/** What the posting itself says about visa sponsorship. */
export function sponsorshipSignal(description: string): Sponsorship {
  if (NEGATIVE.some((p) => p.test(description))) return "no";
  if (POSITIVE.some((p) => p.test(description))) return "yes";
  return "unknown";
}
