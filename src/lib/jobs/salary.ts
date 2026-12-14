export interface SalaryRange {
  min: number;
  max: number;
}

const HOURS_PER_YEAR = 2080;
const AMOUNT = String.raw`\$\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s?([kK])?`;
const RANGE = new RegExp(`${AMOUNT}\\s*(?:-|–|—|to)\\s*(?:USD\\s*)?${AMOUNT}`, "g");

function amount(digits: string, k: string | undefined): number {
  const n = Number(digits.replace(/,/g, ""));
  return k ? n * 1000 : n;
}

/**
 * The yearly pay range a posting states, such as "$150,000 - $200,000" or "$60/hr – $75/hr",
 * from the structured compensation text or the description. Null when none is stated.
 */
export function salaryRange(...texts: string[]): SalaryRange | null {
  for (const text of texts) {
    if (!text) continue;
    for (const m of text.matchAll(RANGE)) {
      let min = amount(m[1], m[2]);
      let max = amount(m[3], m[4] ?? m[2]);
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 20).toLowerCase();
      if (/^\s*(million|billion|[mb]n?\b)/.test(after)) continue;
      if (/^\s*(\/\s*h|per hour|an hour|hourly|\/hr)/.test(after)) {
        min *= HOURS_PER_YEAR;
        max *= HOURS_PER_YEAR;
      }
      if (min >= 20_000 && max >= min && max <= 2_000_000) return { min, max };
    }
  }
  return null;
}

export function formatSalary(n: number): string {
  return n >= 1000 ? `$${Math.round(n / 1000)}K` : `$${n}`;
}
