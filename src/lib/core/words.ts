const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether `typed` begins the text or one of its words: "san" finds "San Diego" and "South San Francisco", not "Kansas". */
export function startsWord(text: string, typed: string): boolean {
  const t = typed.trim();
  return t !== "" && new RegExp(`(^|[^a-z0-9])${escaped(t)}`, "i").test(text);
}

/**
 * The options to offer for what has been typed so far, leaving out those already chosen. Nothing
 * typed gives the first ones; otherwise options that begin with it come before ones where a later word does.
 */
export function suggest(options: string[], typed: string, taken: string[] = [], limit = 12): string[] {
  const chosen = new Set(taken.map((t) => t.toLowerCase()));
  const open = options.filter((o) => !chosen.has(o.toLowerCase()));
  const t = typed.trim().toLowerCase();
  if (!t) return open.slice(0, limit);
  const first = open.filter((o) => o.toLowerCase().startsWith(t));
  const later = open.filter((o) => !o.toLowerCase().startsWith(t) && startsWord(o, t));
  return [...first, ...later].slice(0, limit);
}
