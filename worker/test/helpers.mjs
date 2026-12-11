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

/** A PDF with `pages` pages whose font dictionaries name `fonts` (as LibreOffice embeds them). */
export async function pdfWithFonts(pages, fonts) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) pdf.addPage();
  for (const name of fonts) {
    pdf.context.register(
      pdf.context.obj({ Type: 'Font', Subtype: 'TrueType', BaseFont: `ABCDEF+${name}` })
    );
  }
  return Buffer.from(await pdf.save());
}

/** Stand-in for Gotenberg: answers with the given responses in turn and records the requests. */
export function fakeGotenberg(responses) {
  const requests = [];
  const fetchImpl = async (url, init) => {
    const fields = {};
    const files = [];
    for (const [key, value] of init.body.entries()) {
      if (typeof value === 'string') fields[key] = value;
      else files.push({ field: key, name: value.name, size: value.size });
    }
    requests.push({ url, fields, files, signal: init.signal });
    const next = responses[Math.min(requests.length - 1, responses.length - 1)];
    if (next instanceof Error) throw next;
    return typeof next === 'number'
      ? new Response('engine error', { status: next })
      : new Response(next, { status: 200, headers: { 'Content-Type': 'application/pdf' } });
  };
  return { fetchImpl, requests };
}

/**
 * A text document like a short report: a title, headings, a paragraph, a bullet list and a
 * small table on page 1, and a second page with a paragraph. Returns the PDF bytes.
 */
export async function reportPdf({ extraPageText = 'The second page closes the report.' } = {}) {
  const { StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595, 842]);
  let y = 780;
  const line = (text, { size = 11, font = regular, x = 56, gap = 1.45 } = {}) => {
    page.drawText(text, { x, y, size, font });
    y -= size * gap;
  };
  line('Quarterly Report', { size: 24, font: bold, gap: 1.8 });
  line('Summary', { size: 16, font: bold, gap: 1.6 });
  line('Sales grew steadily across every region this quarter, led by');
  line('strong demand for the new product line.', { gap: 2.2 });
  line('• First item of the list');
  line('• Second item of the list', { gap: 2.2 });
  line('Figures', { size: 16, font: bold, gap: 1.6 });
  for (const [region, q1, q2] of [
    ['Region', 'Q1', 'Q2'],
    ['North', '1,200', '1,350.50'],
    ['South', '980', '1,010'],
  ]) {
    page.drawText(region, { x: 56, y, size: 11, font: regular });
    page.drawText(q1, { x: 220, y, size: 11, font: regular });
    page.drawText(q2, { x: 340, y, size: 11, font: regular });
    y -= 16;
  }
  const second = pdf.addPage([595, 842]);
  second.drawText(extraPageText, { x: 56, y: 780, size: 11, font: regular });
  return Buffer.from(await pdf.save());
}

/** A "scanned" page: the text exists only as pixels in an image (no text layer). */
export async function scannedPdf(lines = ['Invoice 2026', 'Total due 418.50']) {
  const { createCanvas } = await import('@napi-rs/canvas');
  const canvas = createCanvas(1240, 1754); // A4 at 150 dpi
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#111111';
  ctx.font = '44px sans-serif';
  lines.forEach((text, i) => ctx.fillText(text, 120, 200 + i * 90));
  const pdf = await PDFDocument.create();
  const image = await pdf.embedPng(await canvas.encode('png'));
  const page = pdf.addPage([595, 842]);
  page.drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  return Buffer.from(await pdf.save());
}
