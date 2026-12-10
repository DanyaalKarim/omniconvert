import { describe, expect, it } from 'vitest';
import { formatBytes, formatRemaining, joinLabels, middleTruncate } from '@/lib/format';

describe('format', () => {
  it('formats sizes with one decimal', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2.4 * 1024 * 1024)).toBe('2.4 MB');
    expect(formatBytes(150 * 1024)).toBe('150 KB');
  });

  it('formats time left in plain words', () => {
    expect(formatRemaining(119 * 60000)).toBe('1 h 59 min');
    expect(formatRemaining(8 * 60000 + 5000)).toBe('8 min');
    expect(formatRemaining(20000)).toBe('less than a minute');
  });

  it('joins labels and keeps extensions visible', () => {
    expect(joinLabels(['JPG', 'PNG', 'WEBP'])).toBe('JPG, PNG or WEBP');
    const short = middleTruncate('Annual-report-2026-final-version.pdf', 24);
    expect(short.endsWith('version.pdf')).toBe(true);
    expect(short.length).toBe(24);
  });
});
