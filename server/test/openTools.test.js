/** ALL_TOOLS_OPEN: every tool without an account, while size and daily limits stay per plan. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CATALOGUE, requiredPlan } from '../src/config/catalogue.js';
import { describeTool } from '../src/controllers/toolController.js';

afterEach(() => vi.unstubAllEnvs());
const guestTools = () => CATALOGUE.map((entry) => describeTool(entry, 'guest'));

describe('opening every tool (ALL_TOOLS_OPEN)', () => {
  it('keeps the plan rules unless it is switched on', () => {
    const edit = CATALOGUE.find((tool) => tool.slug === 'edit-pdf');
    expect(requiredPlan(edit, {})).toBe('free');
    expect(requiredPlan(edit, { ALL_TOOLS_OPEN: 'false' })).toBe('free');
    vi.stubEnv('ALL_TOOLS_OPEN', '');
    expect(guestTools().filter((tool) => tool.canUse)).toHaveLength(21);
  });

  it('lets a guest use all 32 tools, with guest limits', () => {
    vi.stubEnv('ALL_TOOLS_OPEN', 'true');
    vi.stubEnv('OFFICE_TOOLS_DISABLED', '');
    const tools = guestTools();
    expect(tools.filter((tool) => tool.canUse && tool.minPlan === 'guest')).toHaveLength(32);
    expect(tools.find((tool) => tool.slug === 'ocr-pdf').limits.maxFileBytes).toBe(25 * 1024 ** 2);
  });
});
