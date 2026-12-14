const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–",
  rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', hellip: "…", bull: "•",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

export function htmlToText(raw: string | null | undefined): string {
  if (!raw) return "";
  // Greenhouse returns HTML that is itself entity-escaped, so decode twice.
  let text = decodeEntities(decodeEntities(raw));
  text = text.replace(/<(br|\/p|\/li|\/h\d|\/div)[^>]*>/gi, "\n");
  text = text.replace(/<[^>]+>/g, " ");
  return text.replace(/\s+/g, " ").trim();
}

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+#&/ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const termCache = new Map<string, { stem: string; pattern: RegExp } | null>();

function termPattern(term: string) {
  let cached = termCache.get(term);
  if (cached === undefined) {
    const needle = normalize(term);
    if (!needle) {
      cached = null;
    } else {
      const stem = needle.endsWith("s") && needle.length > 3 ? needle.slice(0, -1) : needle;
      const body = escapeRegExp(stem) + (/[a-z]$/.test(stem) ? "s?" : "");
      cached = { stem, pattern: new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`) };
    }
    termCache.set(term, cached);
  }
  return cached;
}

/** Whole-word match of `term` in already-normalized text, tolerating a plural "s". */
export function containsTerm(haystackNormalized: string, term: string): boolean {
  const compiled = termPattern(term);
  if (!compiled) return false;
  return haystackNormalized.includes(compiled.stem) && compiled.pattern.test(haystackNormalized);
}

export function parseDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = typeof value === "number" ? new Date(value) : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}
