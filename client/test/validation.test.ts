import { describe, expect, it } from 'vitest';
import { acceptAttribute, limitsLine, limitsSpoken, validateFiles } from '@/lib/validation';
import { fileOf, toolBySlug } from './fixtures';

const merge = toolBySlug('merge-pdf');
const word = toolBySlug('word-to-pdf');
const MB = 1024 * 1024;
const run = (files: File[], tool = merge, existingCount = 0, existingBytes = 0) =>
  validateFiles(files, {
    accepts: tool.accepts,
    limits: tool.limits!,
    existingCount,
    existingBytes,
  });

describe('validateFiles', () => {
  it('accepts PDFs within the limits', () => {
    const result = run([fileOf('a.pdf', 10), fileOf('B.PDF', 10)]);
    expect(result.accepted).toHaveLength(2);
    expect(result.rejected).toEqual([]);
  });

  it('refuses the wrong type with a reason', () => {
    const result = run([fileOf('photo.jpg', 10)]);
    expect(result.rejected).toEqual([{ name: 'photo.jpg', reason: 'Not a PDF file.' }]);
  });

  it('refuses empty files and files over the plan limit', () => {
    const result = run([fileOf('empty.pdf', 0), fileOf('big.pdf', 26 * MB)]);
    expect(result.rejected.map((r) => r.reason)).toEqual([
      'This file is empty.',
      'Larger than the 25.0 MB limit for your plan.',
    ]);
  });

  it('stops at the file count limit, counting files already added', () => {
    const result = run([fileOf('a.pdf', 1), fileOf('b.pdf', 1)], merge, 19);
    expect(result.accepted).toHaveLength(1);
    expect(result.rejected[0].reason).toBe('You can add up to 20 files.');
  });

  it('explains one-file tools', () => {
    const result = run([fileOf('a.docx', 1), fileOf('b.docx', 1)], word);
    expect(result.rejected[0].reason).toBe('This tool takes one file at a time.');
  });
});

describe('limits text', () => {
  it('describes the limits visually and for screen readers', () => {
    expect(limitsLine(merge.accepts, merge.limits!)).toBe('PDF · 2–20 files · up to 25.0 MB each');
    expect(limitsSpoken(merge.accepts, merge.limits!)).toBe(
      'Accepts PDF, 2 to 20 files, up to 25.0 MB each.'
    );
  });

  it('builds the file picker accept list', () => {
    expect(acceptAttribute(merge.accepts)).toBe('.pdf,application/pdf');
  });
});
