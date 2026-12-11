import { afterEach, describe, expect, it, vi } from 'vitest';
import { isToolOffline, TASK_TOOLS } from '../src/config/tools.js';
import { describeTool } from '../src/controllers/toolController.js';
import { CATALOGUE } from '../src/config/catalogue.js';

const OFFICE = ['word-to-pdf', 'excel-to-pdf', 'powerpoint-to-pdf', 'html-to-pdf', 'pdf-to-pdfa'];

afterEach(() => vi.unstubAllEnvs());

describe('hosting without the Office engine (OFFICE_TOOLS_DISABLED)', () => {
  it('takes exactly the five Gotenberg tools offline, and only when switched on', () => {
    const offline = Object.keys(TASK_TOOLS).filter((slug) =>
      isToolOffline(slug, { OFFICE_TOOLS_DISABLED: 'true' })
    );
    expect(offline.sort()).toEqual([...OFFICE].sort());
    expect(isToolOffline('word-to-pdf', {})).toBe(false);
    expect(isToolOffline('word-to-pdf', { OFFICE_TOOLS_DISABLED: 'false' })).toBe(false);
  });

  it('describes them as unavailable and not usable; every other tool is unchanged', () => {
    vi.stubEnv('OFFICE_TOOLS_DISABLED', 'true');
    const tools = CATALOGUE.map((entry) => describeTool(entry, 'premium'));
    const word = tools.find((tool) => tool.slug === 'word-to-pdf');
    expect(word.status).toBe('unavailable');
    expect(word.canUse).toBe(false);
    expect(tools.filter((tool) => tool.status === 'available')).toHaveLength(27);
    expect(tools.find((tool) => tool.slug === 'merge-pdf').canUse).toBe(true);
  });
});
