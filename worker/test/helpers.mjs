import { PDFDocument } from 'pdf-lib';

/** A PDF whose pages have distinct widths, so page order can be checked after merging. */
export async function makePdf(widths) {
  const pdf = await PDFDocument.create();
  for (const width of widths) pdf.addPage([width, 300]);
  return Buffer.from(await pdf.save({ useObjectStreams: false }));
}

/** Marks a PDF as encrypted the way real protected PDFs are (an /Encrypt trailer entry). */
export function encrypt(buffer) {
  const text = buffer.toString('latin1');
  return Buffer.from(
    text.replace(/trailer\s*<</, (m) => `${m}\n/Encrypt << /Filter /Standard /V 1 /R 2 >>`),
    'latin1'
  );
}

export async function pageWidths(buffer) {
  const pdf = await PDFDocument.load(buffer);
  return pdf.getPages().map((page) => Math.round(page.getWidth()));
}
