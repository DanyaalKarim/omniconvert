/** Finding the lines of text Edit PDF can change, and their colours (lib/pdfText). */
import { describe, expect, it } from 'vitest';
import { inkAndPaper, joinPieces, type TextPiece } from '@/lib/pdfText';

const piece = (str: string, x: number, y: number, width: number, more = {}): TextPiece => ({
  str,
  x,
  y,
  width,
  size: 10,
  font: 'sans',
  bold: false,
  ...more,
});

describe('lines of text on a page', () => {
  it('joins the words of a line, keeps columns and lines apart', () => {
    const runs = joinPieces(
      [
        piece('world', 125, 100, 25),
        piece('Hello', 100, 100, 22),
        piece('99.00', 400, 100, 25),
        piece('Next', 100, 115, 20),
        piece('   ', 100, 130, 10),
      ],
      600,
      800
    );
    expect(runs.map((run) => run.text)).toEqual(['Hello world', '99.00', 'Next']);
    expect(runs[0].x).toBeCloseTo(100 / 600, 3);
    expect(runs[0].w).toBeCloseTo(50 / 600, 3);
    expect(runs[0].baseline).toBeCloseTo(100 / 800, 3);
  });

  it('does not join bold with plain text', () => {
    const runs = joinPieces(
      [piece('Total', 100, 100, 22, { bold: true }), piece('due', 124, 100, 15)],
      600,
      800
    );
    expect(runs).toHaveLength(2);
  });

  it('reads the page colour and the ink', () => {
    const px = (r: number, g: number, b: number, n: number) =>
      Array.from({ length: n }, () => [r, g, b, 255]).flat();
    expect(
      inkAndPaper([...px(240, 240, 250, 9), ...px(120, 120, 200, 2), ...px(20, 20, 90, 2)])
    ).toEqual({ color: '#14145a', background: '#f0f0fa' });
  });
});
