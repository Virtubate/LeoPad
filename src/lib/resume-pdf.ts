import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { TailoredDocument } from "./tailor";

const PAGE = { width: 612, height: 792, margin: 54 };

/** Standard PDF fonts only cover Windows-1252, so anything else is swapped for a close character. */
function printable(text: string, font: PDFFont): string {
  return [...text.normalize("NFKC")]
    .map((ch) => {
      try {
        font.encodeText(ch);
        return ch;
      } catch {
        return /\s/.test(ch) ? " " : "-";
      }
    })
    .join("");
}

class Writer {
  page: PDFPage;
  y: number;
  constructor(private doc: PDFDocument, private regular: PDFFont, private bold: PDFFont) {
    this.page = doc.addPage([PAGE.width, PAGE.height]);
    this.y = PAGE.height - PAGE.margin;
  }

  private ensure(height: number) {
    if (this.y - height < PAGE.margin) {
      this.page = this.doc.addPage([PAGE.width, PAGE.height]);
      this.y = PAGE.height - PAGE.margin;
    }
  }

  text(raw: string, opts: { size?: number; bold?: boolean; indent?: number; color?: [number, number, number]; gap?: number } = {}) {
    const size = opts.size ?? 10;
    const font = opts.bold ? this.bold : this.regular;
    const indent = opts.indent ?? 0;
    const width = PAGE.width - 2 * PAGE.margin - indent;
    const words = printable(raw, font).split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    for (const l of lines) {
      this.ensure(size * 1.35);
      this.y -= size * 1.35;
      this.page.drawText(l, { x: PAGE.margin + indent, y: this.y, size, font, color: rgb(...(opts.color ?? [0.1, 0.1, 0.12])) });
    }
    this.y -= opts.gap ?? 0;
  }

  bullet(raw: string) {
    this.ensure(14);
    this.page.drawText("-", { x: PAGE.margin + 4, y: this.y - 13.5, size: 10, font: this.regular });
    this.text(raw, { indent: 14, gap: 1.5 });
  }

  heading(title: string) {
    this.y -= 8;
    this.text(title.toUpperCase(), { size: 9.5, bold: true, color: [0.25, 0.28, 0.4], gap: 3 });
    this.page.drawLine({
      start: { x: PAGE.margin, y: this.y + 1 },
      end: { x: PAGE.width - PAGE.margin, y: this.y + 1 },
      thickness: 0.5,
      color: rgb(0.8, 0.82, 0.88),
    });
    this.y -= 3;
  }
}

/** Renders a tailored resume as a plain, ATS-friendly PDF (single column, real text). */
export async function renderResumePdf(name: string, doc: TailoredDocument): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${name} - Resume`);
  const w = new Writer(pdf, await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaBold));
  w.text(name || "Resume", { size: 18, bold: true, gap: 2 });
  if (doc.contact) w.text(doc.contact, { size: 9.5, color: [0.35, 0.37, 0.42] });
  if (doc.headline) w.text(doc.headline, { size: 11, bold: true, color: [0.27, 0.25, 0.7], gap: 2 });
  if (doc.summary) {
    w.heading("Summary");
    w.text(doc.summary);
  }
  if (doc.skills.length) {
    w.heading("Skills");
    w.text(doc.skills.join(", "));
  }
  if (doc.experience.length) {
    w.heading("Experience");
    for (const role of doc.experience) {
      w.y -= 4;
      w.text([role.title, role.company].filter(Boolean).join(", "), { bold: true, size: 10.5 });
      const meta = [role.location, role.dates].filter(Boolean).join("  |  ");
      if (meta) w.text(meta, { size: 9, color: [0.4, 0.42, 0.48], gap: 1 });
      for (const b of role.bullets) w.bullet(b);
    }
  }
  if (doc.education.length) {
    w.heading("Education");
    for (const e of doc.education) w.text(e, { gap: 1 });
  }
  if (doc.certifications.length) {
    w.heading("Certifications");
    for (const c of doc.certifications) w.text(c, { gap: 1 });
  }
  return pdf.save();
}
