/** An email address, a web address that starts with http or www, or a LinkedIn or GitHub address written without either. */
const LINKS = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:https?:\/\/|www\.)[^\s|,;]+|(?:[\w-]+\.)*(?:linkedin|github)\.com(?:\/[^\s|,;]*)?/gi;

export interface ContactPiece {
  text: string;
  /** Where a click on this piece goes: `mailto:` for an email, `https://` for a web address. */
  link?: string;
}

/** A resume's contact line cut into plain text and the pieces that open something when clicked. */
export function contactLinks(contact: string): ContactPiece[] {
  const pieces: ContactPiece[] = [];
  let at = 0;
  for (const match of contact.matchAll(LINKS)) {
    // A full stop or bracket after an address belongs to the sentence, not the address.
    const text = match[0].replace(/[.)\]]+$/, "");
    if (!text) continue;
    if (match.index > at) pieces.push({ text: contact.slice(at, match.index) });
    const web = /^(?:https?:\/\/|www\.)/i.test(text) || !text.includes("@");
    pieces.push({ text, link: !web ? `mailto:${text}` : /^https?:\/\//i.test(text) ? text : `https://${text}` });
    at = match.index + text.length;
  }
  if (at < contact.length) pieces.push({ text: contact.slice(at) });
  return pieces;
}
