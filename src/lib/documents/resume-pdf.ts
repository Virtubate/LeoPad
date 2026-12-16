import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFString, rgb, type Color, type PDFFont, type PDFPage } from "pdf-lib";
import { contactLinks } from "./contact-links";
import type { ResumeEntry, TailoredDocument } from "./tailor";

const PAGE = { width: 612, height: 792, side: 40, top: 32, bottom: 36 };
const NAVY = rgb(0.13, 0.22, 0.42);
const TEXT = rgb(0.1, 0.1, 0.1);
const GREY = rgb(0.33, 0.33, 0.36);
const LINK = rgb(0.02, 0.36, 0.75);
const BODY = 9.6;

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
}

interface Run {
  text: string;
  font: PDFFont;
  color?: Color;
  /** Where a click on this text goes. */
  link?: string;
}

/** Carlito has the same metrics as Calibri, so text sets the way it does in a Word resume. */
async function embedFonts(pdf: PDFDocument): Promise<Fonts> {
  pdf.registerFontkit(fontkit);
  const load = (name: string) => readFile(path.join(process.cwd(), "assets/fonts", `Carlito-${name}.ttf`));
  const [regular, bold, italic] = await Promise.all(["Regular", "Bold", "Italic"].map(load));
  // The fonts are trimmed to Latin text ahead of time, because pdf-lib's own subsetting drops glyphs.
  // Ligatures ("ti", "ft") are measured as two letters but drawn as one glyph, which leaves gaps.
  const options = { subset: false, features: { liga: false, clig: false, dlig: false, calt: false } };
  return {
    regular: await pdf.embedFont(regular, options),
    bold: await pdf.embedFont(bold, options),
    italic: await pdf.embedFont(italic, options),
  };
}

/** Characters the font can't draw would print as empty boxes, so they're swapped for a close one. */
function printable(text: string, font: PDFFont): string {
  const known = new Set(font.getCharacterSet());
  return [...text.normalize("NFKC")].map((ch) => (known.has(ch.codePointAt(0)!) ? ch : /\s/.test(ch) ? " " : "-")).join("");
}

class Writer {
  page: PDFPage;
  y: number;
  constructor(private doc: PDFDocument, readonly fonts: Fonts) {
    this.page = doc.addPage([PAGE.width, PAGE.height]);
    this.y = PAGE.height - PAGE.top;
  }

  ensure(height: number) {
    if (this.y - height < PAGE.bottom) {
      this.page = this.doc.addPage([PAGE.width, PAGE.height]);
      this.y = PAGE.height - PAGE.top;
    }
  }

  /** Wraps runs of mixed fonts into lines; `right` is drawn flush right on the first line (dates). */
  write(runs: Run[], opts: { size?: number; indent?: number; center?: boolean; right?: Run; bullet?: boolean; lead?: number; after?: number } = {}) {
    const size = opts.size ?? BODY;
    const indent = opts.indent ?? 0;
    const lineHeight = size * (opts.lead ?? 1.28);
    const left = PAGE.side + indent;
    const full = PAGE.width - PAGE.side - left;
    const rightWidth = opts.right ? opts.right.font.widthOfTextAtSize(printable(opts.right.text, opts.right.font), size) + 14 : 0;

    const words = runs.flatMap((r) =>
      printable(r.text, r.font).split(/(?<=\s)/).filter(Boolean).map((w) => ({ ...r, text: w })),
    );
    const lines: Run[][] = [[]];
    let width = 0;
    for (const word of words) {
      const w = word.font.widthOfTextAtSize(word.text.trimEnd(), size);
      const limit = full - (lines.length === 1 ? rightWidth : 0);
      if (width + w > limit && lines[lines.length - 1].length) {
        lines.push([]);
        width = 0;
      }
      lines[lines.length - 1].push(word);
      width += word.font.widthOfTextAtSize(word.text, size);
    }

    lines.forEach((line, i) => {
      this.ensure(lineHeight);
      this.y -= lineHeight;
      const lineWidth = line.reduce((sum, r, j) => sum + r.font.widthOfTextAtSize(j === line.length - 1 ? r.text.trimEnd() : r.text, size), 0);
      let x = opts.center ? (PAGE.width - lineWidth) / 2 : left;
      if (i === 0 && opts.bullet) this.page.drawText("•", { x: left - 10, y: this.y, size, font: this.fonts.regular, color: TEXT });
      for (const r of line) {
        this.page.drawText(r.text, { x, y: this.y, size, font: r.font, color: r.color ?? TEXT });
        if (r.link) this.link(r.link, x, r.font.widthOfTextAtSize(r.text.trimEnd(), size), size);
        x += r.font.widthOfTextAtSize(r.text, size);
      }
      if (i === 0 && opts.right) {
        const text = printable(opts.right.text, opts.right.font);
        const w = opts.right.font.widthOfTextAtSize(text, size);
        this.page.drawText(text, { x: PAGE.width - PAGE.side - w, y: this.y, size, font: opts.right.font, color: opts.right.color ?? TEXT });
      }
    });
    this.y -= opts.after ?? 0;
  }

  /** Makes the text just drawn at `x` on the current line open `url` when clicked. The text itself is unchanged. */
  private link(url: string, x: number, width: number, size: number) {
    const { context } = this.doc;
    // Brackets and backslashes would end the address early inside the PDF.
    const uri = encodeURI(url).replace(/[()\\]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
    const annotation = context.obj({
      Type: "Annot", Subtype: "Link", Border: [0, 0, 0],
      Rect: [x, this.y - size * 0.25, x + width, this.y + size * 0.8],
      A: { Type: "Action", S: "URI", URI: PDFString.of(uri) },
    });
    this.page.node.addAnnot(context.register(annotation));
  }

  heading(title: string) {
    this.ensure(40);
    this.y -= 7;
    this.write([{ text: title.toUpperCase(), font: this.fonts.bold, color: NAVY }], { size: 10.8 });
    this.y -= 3;
    this.page.drawLine({ start: { x: PAGE.side, y: this.y }, end: { x: PAGE.width - PAGE.side, y: this.y }, thickness: 0.9, color: NAVY });
    this.y -= 3;
  }

  entry(e: ResumeEntry, indent = 0) {
    const runs: Run[] = [];
    if (e.lead) runs.push({ text: `${e.lead}: `, font: this.fonts.bold });
    if (e.text) runs.push({ text: e.text, font: this.fonts.regular });
    const right = e.date ? { text: e.date, font: this.fonts.regular } : undefined;
    this.write(runs, e.bullet ? { indent: indent + 28, bullet: true, right, after: 1 } : { indent, right, after: 1.5 });
  }
}

function header(w: Writer, doc: TailoredDocument, fallbackName: string, after: number) {
  const { bold, regular } = w.fonts;
  w.write([{ text: (doc.header.name || fallbackName || "Resume").toUpperCase(), font: bold, color: NAVY }], { size: 21, center: true, lead: 1.1 });
  if (doc.header.tagline) w.write([{ text: doc.header.tagline, font: bold, color: GREY }], { size: 8.6, center: true, lead: 1.5 });
  if (doc.header.contact) {
    const parts = doc.header.contact.split(/\s*\|\s*/);
    const runs = parts.flatMap((part, i): Run[] => [
      ...(i ? [{ text: "  |  ", font: regular, color: GREY }] : []),
      ...contactLinks(part).map((piece) => ({ text: piece.text, font: regular, color: piece.link ? LINK : TEXT, link: piece.link })),
    ]);
    w.write(runs, { size: 8.6, center: true, lead: 1.4 });
  }
  w.y -= after;
}

/** Renders the tailored resume in the layout of a classic one-column resume, as real (ATS-readable) text. */
export async function renderResumePdf(name: string, doc: TailoredDocument): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${doc.header.name || name} - Resume`);
  const w = new Writer(pdf, await embedFonts(pdf));
  const { bold, italic, regular } = w.fonts;
  header(w, doc, name, 0);
  for (const section of doc.sections) {
    w.heading(section.title);
    for (const p of section.paragraphs) w.write([{ text: p, font: regular }], { after: 2 });
    for (const e of section.entries) w.entry(e);
    for (const role of section.roles) {
      w.ensure(36);
      w.y -= 3;
      w.write([{ text: role.title, font: bold }], { size: 10, right: role.dates ? { text: role.dates, font: bold } : undefined });
      if (role.subtitle) w.write([{ text: role.subtitle, font: italic, color: GREY }], { after: 1.5 });
      for (const e of role.entries) w.entry(e);
    }
  }
  return pdf.save();
}

/** Renders the cover letter with the same header as the resume. */
export async function renderCoverLetterPdf(name: string, doc: TailoredDocument): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${doc.header.name || name} - Cover letter`);
  const w = new Writer(pdf, await embedFonts(pdf));
  header(w, doc, name, 6);
  w.page.drawLine({ start: { x: PAGE.side, y: w.y }, end: { x: PAGE.width - PAGE.side, y: w.y }, thickness: 0.9, color: NAVY });
  w.y -= 22;
  for (const paragraph of doc.coverLetter.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)) {
    for (const line of paragraph.split("\n")) w.write([{ text: line.trim(), font: w.fonts.regular }], { size: 11, lead: 1.35 });
    w.y -= 9;
  }
  return pdf.save();
}
