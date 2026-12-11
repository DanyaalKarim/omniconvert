/**
 * The golden-corpus comparison itself, on generated PDFs (runs everywhere, no Gotenberg).
 */
import { describe, it, expect } from 'vitest';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { comparePdfs } from './compare.mjs';

async function letter({ shiftTable = 0, withTable = true } = {}) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([595, 842]);
  page.drawText('Quarterly report', { x: 60, y: 760, size: 28, font });
  for (let line = 0; line < 12; line += 1) {
    page.drawText('Revenue grew in every region this quarter.', {
      x: 60,
      y: 700 - line * 18,
      size: 12,
      font,
    });
  }
  if (withTable) {
    for (let row = 0; row < 6; row += 1) {
      page.drawRectangle({
        x: 60,
        y: 380 - row * 40 - shiftTable,
        width: 475,
        height: 40,
        borderColor: rgb(0, 0, 0),
        borderWidth: 1.5,
        color: row === 0 ? rgb(0.2, 0.3, 0.6) : undefined,
      });
    }
  }
  return Buffer.from(await pdf.save());
}

describe('golden corpus comparison (FR-T12-05)', () => {
  it('scores identical output as 1 and catches a lost or moved table', async () => {
    const reference = await letter();
    const same = await comparePdfs(reference, await letter());
    expect(same).toMatchObject({ pagesExpected: 1, pagesActual: 1 });
    expect(same.scores[0]).toBeGreaterThan(0.999);

    const lost = await comparePdfs(reference, await letter({ withTable: false }));
    const moved = await comparePdfs(reference, await letter({ shiftTable: 120 }));
    expect(lost.scores[0]).toBeLessThan(same.scores[0]);
    expect(moved.scores[0]).toBeLessThan(same.scores[0]);
  }, 60000);
});
