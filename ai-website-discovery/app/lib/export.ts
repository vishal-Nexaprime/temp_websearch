import { Document, ExternalHyperlink, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from "pdf-lib";

const lines = (md: string) =>
  md.split("\n").map((l) => {
    const level = Math.min(l.match(/^#{1,4}(?= )/)?.[0].length ?? 0, 3);
    return { level, text: l.replace(/^#{1,4} /, "").replace(/\*\*|`/g, "").replace(/^[-*] /, "• ") };
  });

export async function toDocx(md: string) {
  const heads = [undefined, HeadingLevel.TITLE, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2];
  const children = lines(md).map(({ level, text }) =>
    new Paragraph({
      heading: heads[level],
      spacing: { after: 120 },
      children: text.split(/(https?:\/\/\S+)/).map((part, i) =>
        i % 2 ? new ExternalHyperlink({ link: part, children: [new TextRun({ text: part, style: "Hyperlink" })] }) : new TextRun(part)
      ),
    })
  );
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}

export async function toPdf(md: string) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595, 842]);
  let y = 790;
  for (const { level, text } of lines(md)) {
    const size = [11, 18, 14, 12][level];
    const font = level ? bold : regular;
    // the built-in PDF fonts only cover Latin characters
    const safe = text.replace(/[^\x20-\x7E\xA0-\xFF‘’“”–—•…]/g, "?");
    const rows: string[] = [""];
    for (let word of safe.split(" ")) {
      const last = rows[rows.length - 1];
      if (font.widthOfTextAtSize(`${last} ${word}`, size) <= 495) { rows[rows.length - 1] = last ? `${last} ${word}` : word; continue; }
      while (font.widthOfTextAtSize(word, size) > 495) {
        let n = word.length;
        while (font.widthOfTextAtSize(word.slice(0, n), size) > 495) n--;
        rows.push(word.slice(0, n));
        word = word.slice(n);
      }
      rows.push(word);
    }
    const url = safe.match(/https?:\/\/\S+/)?.[0];
    for (const row of rows) {
      if (y < 60) { page = pdf.addPage([595, 842]); y = 790; }
      page.drawText(row, { x: 50, y, size, font, color: rgb(0.1, 0.1, 0.15) });
      if (url && row.includes("http")) {
        const link = pdf.context.register(pdf.context.obj({
          Type: "Annot", Subtype: "Link", Rect: [50, y - 2, 545, y + size], Border: [0, 0, 0],
          A: { Type: "Action", S: "URI", URI: PDFString.of(url) },
        }));
        const annots = page.node.lookup(PDFName.of("Annots")) as any;
        if (annots) annots.push(link);
        else page.node.set(PDFName.of("Annots"), pdf.context.obj([link]));
      }
      y -= size * 1.5;
    }
    y -= 4;
  }
  return pdf.save();
}